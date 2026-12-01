"""Read-only, explicit batch preview. A plan is never a reservation."""
import argparse
import json
import re


MAX_MEMBERS = 4


def labels(issue):
    return {item['name'] for item in issue['labels']}


def plan(selected, issues, occupied, base, domain, rationale, parse_dependencies):
    """Validate a snapshot of manually selected related work; no writes."""
    numbers = list(selected)
    if not 2 <= len(numbers) <= MAX_MEMBERS or len(set(numbers)) != len(numbers):
        raise ValueError('Select 2–4 distinct issue numbers')
    if any(type(n) is not int or n <= 0 for n in numbers):
        raise ValueError('Expected positive issue numbers')
    if not re.fullmatch(r'[a-f0-9]{40}', base):
        raise ValueError('Expected an exact main SHA')
    if not domain.strip() or not rationale.strip():
        raise ValueError('Record the common domain and coherence rationale')
    members = set(numbers)
    needs = {}
    priorities = set()
    for n in sorted(members):
        item = issues.get(n)
        if not item or item.get('number') != n or 'pull_request' in item:
            raise ValueError(f'#{n}: missing issue or not an issue')
        tags = labels(item)
        if item.get('state') != 'open' or 'ready' not in tags or 'blocked' in tags:
            raise ValueError(f'#{n}: expected open, ready, unblocked issue')
        if n in occupied:
            raise ValueError(f'#{n}: existing claim or open PR')
        priority = {x for x in tags if x.startswith('priority:')}
        if len(priority) != 1 or not priority <= {'priority:1', 'priority:2', 'priority:3', 'priority:4'}:
            raise ValueError(f'#{n}: expected one recognized priority')
        priorities.update(priority)
        deps = set(parse_dependencies(item.get('body')))
        for d in sorted(deps - members):
            dep = issues.get(d)
            if (not dep or dep.get('number') != d or 'pull_request' in dep
                    or dep.get('state') != 'closed' or dep.get('state_reason') != 'completed'):
                raise ValueError(f'#{n}: external dependency #{d} incomplete')
        needs[n] = deps
    if len(priorities) != 1:
        raise ValueError('Do not mix priorities to fill a batch')
    ordered = []
    remaining = set(members)
    while remaining:
        available = sorted(n for n in remaining if not needs[n] & remaining)
        if not available:
            raise ValueError('Cycle in selected dependency graph')
        n = available[0]
        ordered.append(n)
        remaining.remove(n)
    return {
        'kind': 'preview-only', 'base': base, 'priority': next(iter(priorities)),
        'domain': domain.strip(), 'coherence_rationale': rationale.strip(),
        'members': [{'issue': n, 'dependencies': sorted(needs[n]),
                     'updated_at': issues[n].get('updated_at')} for n in ordered],
        'warning': 'Snapshot only; no claim, reservation or merge authority. Review scope/risk and refresh before acquisition.',
    }


def collect(agent, numbers, domain, rationale, base):
    """Use fresh issue/ref/PR reads; API errors other than a missing ref fail closed."""
    if not 2 <= len(numbers) <= MAX_MEMBERS or len(set(numbers)) != len(numbers) or any(n <= 0 for n in numbers):
        raise ValueError('Select 2–4 distinct positive issue numbers')
    issues = {n: agent.api(f'issues/{n}') for n in numbers}
    occupied = set()
    for n in numbers:
        try:
            agent.api(f'git/ref/heads/{agent.branch(n)}')
        except agent.ApiError as error:
            if 'HTTP 404' not in str(error):
                raise
        else:
            occupied.add(n)
        if agent.delivery.open_pull(agent.api, agent.REPO, n):
            occupied.add(n)
    for n in numbers:
        for d in agent.dependencies(issues[n].get('body')):
            if d not in issues:
                issues[d] = agent.api(f'issues/{d}')
    result = plan(numbers, issues, occupied, base, domain, rationale, agent.dependencies)
    if agent.api('git/ref/heads/main')['object']['sha'] != base:
        raise ValueError('Main changed during preview; refresh and retry')
    return result


def register(commands):
    sub = commands.add_parser('batch-plan', help='Preview explicit related issues without reserving them')
    sub.add_argument('numbers', type=int, nargs='+')
    sub.add_argument('--domain', required=True)
    sub.add_argument('--rationale', required=True)


def dispatch(args, root, agent):
    if args.command != 'batch-plan':
        return False
    base = agent.current_main(root)
    print(json.dumps(collect(agent, args.numbers, args.domain, args.rationale, base), indent=2))
    return True
