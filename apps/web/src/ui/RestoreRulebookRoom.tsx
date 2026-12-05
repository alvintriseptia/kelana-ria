import { PageHeader } from "./PageHeader";

export function RestoreRulebookRoom({ failure, onRetry, onSignIn, onBack }: {
  failure?: "retry" | "sign-in" | "unavailable";
  onRetry: () => void;
  onSignIn: () => void;
  onBack: () => void;
}) {
  const message = failure === "retry" ? "Sambungan belum bisa dikonfirmasi. Coba periksa ruang lagi."
    : failure === "sign-in" ? "Masuk dengan akun yang memiliki kursi di ruang ini."
    : failure === "unavailable" ? "Ruang tidak tersedia untuk akun ini."
    : "Memeriksa kursi dan keadaan permainan…";
  return (
    <section class="rb-shell">
      <PageHeader title="Membuka ruang" />
      <div class="rb-card">
        <p role="status" aria-atomic="true">{message}</p>
        <div class="rb-actions">
          {failure === "retry" && <button type="button" class="primary" onClick={onRetry}>Coba Lagi</button>}
          {failure === "sign-in" && <button type="button" class="primary" onClick={onSignIn}>Masuk dengan Email</button>}
          <button type="button" class="secondary" onClick={onBack}>Kembali ke Arena</button>
        </div>
      </div>
    </section>
  );
}
