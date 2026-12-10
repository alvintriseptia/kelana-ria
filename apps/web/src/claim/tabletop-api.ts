import type {
  ClaimPlaytestInvitation, ClaimPlaytestReport, ClaimRoomInvitation, ClaimSandboxAuditEntry, ClaimSandboxView, ClaimTabletopMap, ClaimTabletopMovement,
  ClaimTeamCaptainPosition, ClaimTeamChallengeView, ClaimTeamHistoryEvent,
  ClaimTeamLobbyView, ClaimTeamMatchOverview, ClaimTeamRoomInfo, ClaimTeamRoomMode,
  ClaimTeamPhotoSummary,
} from "@kelana-ria/contracts";
import { fetchApiJson } from "../player-errors";

export type TabletopKey = { packId: string; version: number; roomMode?: ClaimTeamRoomMode; publicRoom?: string; playtestRoom?: string };
export type TabletopMatch = { map: ClaimTabletopMap; movement: ClaimTabletopMovement | null; captainPositions: ClaimTeamCaptainPosition[] } & (
  | { scope: "team"; match: ClaimTeamChallengeView }
  | { scope: "organizer"; match: ClaimTeamMatchOverview }
);
export type TabletopReply = {
  ok?: boolean;
  error?: string;
  revision?: number;
  started?: boolean;
  actionAccepted?: boolean;
  publicRoom?: string;
  invitation?: ClaimRoomInvitation | ClaimPlaytestInvitation;
  lobby?: ClaimTeamLobbyView;
  captainPositions?: ClaimTeamCaptainPosition[];
  room?: ClaimTeamRoomInfo;
  field?: { map: ClaimTabletopMap };
  sandbox?: ClaimSandboxView;
  sandboxAudit?: ClaimSandboxAuditEntry[];
  report?: ClaimPlaytestReport;
  events?: ClaimTeamHistoryEvent[];
  photos?: ClaimTeamPhotoSummary[];
} & ({
  scope: "team"; match: ClaimTeamChallengeView;
  tabletop?: { map: ClaimTabletopMap; movement: ClaimTabletopMovement };
} | {
  scope: "organizer"; match: ClaimTeamMatchOverview;
  tabletop?: { map: ClaimTabletopMap; movement: null };
} | { scope?: undefined });

export function tabletopLink({ packId, version, roomMode, publicRoom, playtestRoom }: TabletopKey, invite = false) {
  const play = publicRoom ? "claim-field" : roomMode === "real-gps" ? "claim-field-preview" : roomMode === "sandbox" ? "claim-sandbox" : "claim-tabletop";
  return "/?" + new URLSearchParams({ play, pack: packId, version: String(version),
    ...(publicRoom && { claimRoom: publicRoom }), ...(playtestRoom && { playtestRoom }), ...(invite && { invite: "1" }) });
}

export function sendTabletop<Reply extends { ok?: boolean; error?: string } = TabletopReply>(
  key: TabletopKey, type: string, fields: Record<string, unknown>, signal: AbortSignal,
) {
  return fetchApiJson<Reply>("/api/rulebooks", {
    body: { ...fields, ...key, type, roomMode: key.roomMode ?? "competitive-tabletop" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    cache: "no-store",
  });
}

export function submitClaimPlaytestAnswer(key: TabletopKey & { playtestRoom: string }, action: unknown, signal: AbortSignal) {
  const query = new URLSearchParams({ playtestRoom: key.playtestRoom });
  return fetchApiJson<TabletopReply>(`/api/rulebooks/claim-team/${key.packId}/${key.version}/submit?${query}`, {
    body: action,
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    cache: "no-store",
  });
}

const errors: Record<string, string> = {
  "claim-invite-closed": "Undangan sudah ditutup. Minta undangan baru dari penyelenggara.",
  "choose-team": "Pilih tim yang tersedia.",
  "invalid-player-name": "Isi nama pemain, maksimal 32 karakter.",
  "duplicate-player-name": "Nama ini sudah dipakai di ruang. Pilih nama lain.",
  "invalid-team-name": "Isi nama tim, maksimal 32 karakter.",
  "invalid-team-color": "Pilih warna tim yang tersedia.",
  "duplicate-team-name": "Nama tim sudah dipakai. Pilih nama lain.",
  "team-not-empty": "Pindahkan semua anggota sebelum menghapus tim.",
  "claim-team-full": "Tim ini sudah penuh. Pilih tim lain.",
  "claim-team-limit": "Jumlah tim sudah mencapai batas edisi ini.",
  "transfer-before-moving": "Alihkan kapten kepada anggota lain sebelum pindah atau keluar dari tim.",
  "team-needs-players": "Tambahkan pemain sebelum kapten menyatakan siap.",
  "auth-required": "Sesi masuk telah berakhir. Masuk lagi dengan akun yang diundang.",
  "claim-team-lobby-unavailable": "Ruang belum tersedia untuk akun ini. Periksa undangan atau minta kreator menambahkan ID akunmu.",
  "claim-team-lobby-exists": "Ruang untuk versi ini sudah dibuat. Buka lobi yang ada.",
  "invalid-team-roster": "Periksa ID akun terdaftar, anggota yang rangkap, dan batas ukuran tim.",
  "invalid-tabletop-manifest": "Periksa titik mulai, sambungan rute dan parameter tantangan. Rute harus melalui koordinat dalam batas peta dan berakhir tepat di landmark.",
  "validation-failed": "Periksa bundel draf dan lengkapi aturan serta landmark yang belum valid.",
  "claim-team-challenges-required": "Lengkapi tantangan di setiap landmark sebelum mulai.",
  "teams-not-ready": "Tunggu semua kapten menyatakan siap, lalu coba lagi.",
  "captain-only": "Hanya kapten saat ini yang dapat melakukan aksi ini.",
  "route-unavailable": "Tidak ada rute tersimpan ke landmark ini dari posisi tim saat ini.",
  "invalid-location": "Pilih landmark yang tersedia di ruang uji.",
  "already-at-landmark": "Tim sudah berada di landmark ini.",
  "reward-expired": "Waktu penawaran hadiah sudah habis.",
  "reward-unavailable": "Penawaran hadiah sudah ditutup atau tidak tersedia untuk tim ini.",
  "hand-full": "Inventaris berubah atau penuh. Pilih kartu yang akan diganti, lalu coba lagi.",
  "invalid-selection": "Pilihan tidak berlaku. Periksa penawaran dan kartu tim, lalu coba lagi.",
  "action-id-used": "Aksi ini sudah dipakai. Periksa keadaan kartu tim sebelum mencoba lagi.",
  "team-busy": "Selesaikan aktivitas tim yang sedang berlangsung terlebih dahulu.",
  "already-queued": "Tim sudah masuk antrean. Periksa posisi tim.",
  "claim-right-closed": "Hak klaim sudah berakhir. Periksa hasil antrean.",
  "game-ended": "Waktu permainan sudah habis. Lihat hasil akhir.",
  "outside-radius": "Tim harus sudah tiba di landmark untuk melakukan aksi ini.",
  "stale-fix": "Lokasi sudah kedaluwarsa. Coba lagi setelah berhenti di landmark.",
  "inaccurate-fix": "Posisi belum cukup akurat. Berhenti di area terbuka, lalu periksa posisi lagi.",
  "invalid-fix": "Posisi GPS belum valid. Periksa posisi lagi dari tempat aman.",
  "timeout": "Waktu tantangan sudah habis. Pilih landmark lain saat tim menunggu.",
  "attempt-closed": "Percobaan ini sudah ditutup. Lihat status landmark.",
  "invalid-submission": "Periksa jawaban sebelum mengirim kembali.",
  "wrong-answer": "Jawaban belum tepat. Lihat waktu tunggu di landmark ini atau pilih landmark lain.",
  "invalid-photo": "Foto tidak dapat dibaca. Pilih foto lain dan kirim kembali.",
  "photo-processing-failed": "Foto belum dapat diproses. Coba kirim kembali sebelum waktu habis.",
  "photo-storage-unavailable": "Foto belum tersimpan. Coba kirim kembali sebelum waktu habis.",
  "not-landmark-owner": "Tim sudah tidak menguasai landmark ini.",
  "protection-ended": "Perlindungan landmark sudah berakhir. Kartu tetap di inventaris.",
  "protection-changed": "Perlindungan berubah. Periksa target dan pilih lagi.",
  "detour-target-unavailable": "Pilihan Detour sudah tidak tersedia. Pilih target lain yang diizinkan.",
  "detour-blocked": "Detour memblokir tantangan baru di landmark ini untuk sementara.",
  "silent-hand-active": "Silent Hand memblokir penggunaan Curse baru.",
  "fragile-shield-active": "Fragile Shield memblokir penggunaan Shield.",
  "cooldown-unavailable": "Waktu tunggu percobaan ulang sudah berakhir atau tidak tersedia.",
  "cooldown-changed": "Waktu tunggu percobaan ulang berubah. Pilih ulang landmark.",
  "second-chance-already-used": "Tim sudah menggunakan Second Chance di landmark ini.",
  "invalid-recycle-target": "Pilih kartu Defense atau Espionage yang pernah dimainkan timmu dari buangan.",
  "recycle-target-unavailable": "Kartu pilihan sudah tidak tersedia di buangan tim.",
  "extra-draw-pending": "Extra Draw sudah aktif untuk penemuan berikutnya.",
  "filtering-limit-reached": "Batas aktivasi filter sudah terpakai sejak penemuan terakhir. Selesaikan penemuan landmark baru terlebih dahulu.",
  "no-cards-available": "Tidak ada kartu yang tersedia di dek atau buangan untuk ditarik saat ini. Kartu tidak terpakai.",
  "decoy-active": "Tim masih memiliki Decoy aktif.",
  "decoy-target-unavailable": "Landmark ini terkunci atau sedang menjadi lokasi tantangan timmu.",
  "stakeout-active": "Tim masih memiliki Stakeout aktif.",
  "wiretap-active": "Tim masih memiliki Wiretap aktif.",
  "undercover-active": "Undercover masih aktif untuk timmu.",
  "broken-signal-active": "Broken Signal memblokir penggunaan Espionage baru.",
  "card-unavailable": "Kartu yang dipilih sudah tidak tersedia di inventaris tim.",
  "invalid-curse-target": "Pilih tim lawan sebagai target.",
  "curse-protected": "Tim yang dipilih tidak dapat menerima Curse saat ini.",
  "no-active-curse": "Tim tidak sedang terkena Curse.",
  "invalid-payment": "Pilih jumlah kartu tambahan yang diminta dari inventaris tim.",
  "shield-already-used": "Shield sudah digunakan dalam siklus kepemilikan ini.",
  "shield-unavailable": "Shield ini sudah tidak ada di inventaris tim.",
  "activation-used": "Aksi ini sudah diproses. Periksa perlindungan dan inventaris tim.",
  "landmark-locked": "Landmark dikunci permanen. Pilih tujuan lain.",
  "landmark-claimed": "Landmark sudah diklaim permanen. Pilih tujuan lain.",
  "lock-unavailable": "Token kunci tidak digunakan di edisi ini.",
  "lock-token-spent": "Token kunci tim sudah digunakan.",
  "organizer-only": "Hanya fasilitator ruang ini yang dapat melakukan aksi ini.",
  "sandbox-clock-running": "Jeda waktu sebelum memajukannya.",
  "sandbox-clock-unchanged": "Status waktu sudah berubah. Periksa status lalu coba lagi.",
  "sandbox-attempt-unavailable": "Percobaan ini sudah tidak aktif. Pilih percobaan lain.",
  "sandbox-destination-unavailable": "Pilih tim dan landmark di ruang ini.",
  "sandbox-card-unavailable": "Kartu ini sudah tidak tersedia di tumpukan tarik.",
  "action-conflict": "Permintaan dengan ID ini sudah diproses. Periksa keadaan ruang.",
  "claim-team-match-started": "Permainan sudah dimulai. Perbarui tampilan.",
  "pack-purchase-required": "Beli edisi ini di katalog terlebih dahulu sebelum membuat ruang.",
};

export function tabletopError(code?: string) {
  return (code && Object.hasOwn(errors, code) ? errors[code] : undefined)
    ?? "Aksi belum dapat dikonfirmasi. Perbarui ruang dan periksa status tim sebelum mencoba lagi.";
}

const teamNames = new Map([["east", "Tim Timur"], ["west", "Tim Barat"], ["central", "Tim Tengah"], ["north", "Tim Utara"],
  ["south", "Tim Selatan"], ["extra", "Tim Enam"]]);
export const teamName = (id: string) => teamNames.get(id) ?? id;

export function copyTabletopText(text: string, field: HTMLInputElement, done: () => void) {
  field.focus();
  field.select();
  void navigator.clipboard?.writeText(text).then(done).catch(() => {});
}
