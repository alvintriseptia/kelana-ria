import re
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from batch_plan import collect, plan

BASE = 'a' * 40


def issue(n, deps=(), state='open', reason=None, priority='priority:1', extra=()):
    return {'number': n, 'state': state, 'state_reason': reason,
            'labels': [{'name': x} for x in ('ready', priority, *extra)],
            'body': '## Dependencies\n' + (', '.join(f'#{d}' for d in deps) or 'None')}


def parse(body):
    if not body or not re.fullmatch(r'## Dependencies\n(?:None|#\d+(?:, #\d+)*)', body):
        raise ValueError('Invalid dependencies')
    return [int(n) for n in re.findall(r'#(\d+)', body)]


class BatchPlanTests(unittest.TestCase):
    def preview(self, items, selected=(3, 2), occupied=()):
        return plan(selected, {x['number']: x for x in items}, set(occupied), BASE,
                    'studio', 'same component; shared acceptance context', parse)

    def test_topological_order_and_external_completed(self):
        out = self.preview([issue(3, (2,)), issue(2, (1,)), issue(1, state='closed', reason='completed')])
        self.assertEqual([x['issue'] for x in out['members']], [2, 3])
        self.assertEqual(out['kind'], 'preview-only')

    def test_stable_independent_order(self):
        self.assertEqual([x['issue'] for x in self.preview([issue(3), issue(2)])['members']], [2, 3])

    def test_incomplete_external(self):
        for items in ([issue(3, (1,)), issue(2)], [issue(3, (1,)), issue(2), issue(1)],
                      [issue(3, (1,)), issue(2), issue(1, state='closed', reason='not_planned')]):
            with self.subTest(items=items), self.assertRaises(ValueError):
                self.preview(items)

    def test_cycle(self):
        for items in ([issue(3, (2,)), issue(2, (3,))], [issue(3, (3,)), issue(2)]):
            with self.assertRaisesRegex(ValueError, 'Cycle'):
                self.preview(items)

    def test_blocked_closed_claimed_and_mixed_priority(self):
        for items, occupied in (([issue(3, extra=('blocked',)), issue(2)], ()),
                                ([issue(3, state='closed'), issue(2)], ()),
                                ([issue(3), issue(2)], (2,)),
                                ([issue(3, priority='priority:4'), issue(2)], ())):
            with self.subTest(items=items), self.assertRaises(ValueError):
                self.preview(items, occupied=occupied)

    def test_bad_members_and_invalid_dependencies(self):
        for selected in ((2,), (2, 2), (2, 3, 4, 5, 6), (0, 2), (2, 9)):
            with self.assertRaises(ValueError):
                self.preview([issue(2), issue(3)], selected)
        with self.assertRaises(ValueError):
            self.preview([issue(2), {**issue(3), 'body': 'no dependency section'}])

    def test_pull_request_is_not_issue(self):
        with self.assertRaises(ValueError):
            self.preview([issue(2), {**issue(3), 'pull_request': {}}])

    def test_collect_read_only_and_main_change(self):
        class ApiError(RuntimeError):
            pass

        def request(path):
            if path.startswith('issues/'):
                return issue(int(path.split('/')[-1]))
            if path.startswith('git/ref/heads/agent/'):
                raise ApiError('HTTP 404')
            if path == 'git/ref/heads/main':
                return {'object': {'sha': BASE}}
            raise AssertionError(path)

        api = Mock(side_effect=request)
        agent = SimpleNamespace(api=api, ApiError=ApiError, REPO='owner/repo',
                                branch=lambda n: f'agent/issue-{n}', dependencies=parse,
                                delivery=SimpleNamespace(open_pull=Mock(return_value=None)))
        self.assertEqual(len(collect(agent, [2, 3], 'studio', 'related', BASE)['members']), 2)
        self.assertTrue(all(not c.kwargs for c in api.call_args_list))
        with self.assertRaisesRegex(ValueError, 'Main changed'):
            collect(agent, [2, 3], 'studio', 'related', 'b' * 40)
        agent.delivery.open_pull.return_value = {'number': 9}
        with self.assertRaisesRegex(ValueError, 'existing claim'):
            collect(agent, [2, 3], 'studio', 'related', BASE)

    def test_collect_permission_error_not_missing_ref(self):
        class ApiError(RuntimeError):
            pass

        def request(path):
            if path.startswith('issues/'):
                return issue(int(path.split('/')[-1]))
            raise ApiError('HTTP 403')

        agent = SimpleNamespace(api=request, ApiError=ApiError, branch=lambda n: f'agent/issue-{n}')
        with self.assertRaises(ApiError):
            collect(agent, [2, 3], 'studio', 'related', BASE)


if __name__ == '__main__':
    unittest.main()
