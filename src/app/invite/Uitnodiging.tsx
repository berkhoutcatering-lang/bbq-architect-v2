/** De uitnodiging zelf. Wie alleen telt wordt geen lid; dat staat er dan ook niet. */
export default function Uitnodiging({ invite, onAccept }: { invite: { email: string; role: string; organization_name?: string }; onAccept: () => void }) {
  const teller = invite.role === 'Teller';
  return (
    <div
      className="rounded-2xl p-6 mt-4"
      style={{ background: 'var(--card)', border: '1px solid var(--border)' }}
    >
      <h2 className="text-xl font-bold text-[var(--text)] mb-2">Je bent uitgenodigd!</h2>
      <p className="text-[var(--muted)] mb-4">
        {teller ? (
          <>Je gaat leveringen tellen voor <strong className="text-[var(--text)]">{invite.organization_name}</strong>. Log in als {invite.email}. Meer dan tellen kun je hier niet. Nog geen account? Vraag het aan degene die je uitnodigde.</>
        ) : (
          <>
            Word lid van <strong className="text-[var(--text)]">{invite.organization_name}</strong> als{' '}
            <strong className="text-[var(--brand)]">{invite.role}</strong>.
          </>
        )}
      </p>
      <button
        onClick={onAccept}
        className="w-full py-2.5 rounded-lg font-semibold text-[var(--bg)]"
        style={{ background: 'var(--brand)' }}
      >
        Uitnodiging accepteren
      </button>
    </div>
  );
}
