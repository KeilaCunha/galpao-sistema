import { Lock } from "lucide-react";
import type { ReactNode } from "react";

export function CampoTravado({
  travado,
  onLiberar,
  children,
}: {
  travado: boolean;
  onLiberar: () => void;
  children: ReactNode;
}) {
  if (!travado) return <>{children}</>;
  return (
    <div className="relative">
      <div className="pointer-events-none">{children}</div>
      <button
        type="button"
        onClick={onLiberar}
        className="absolute inset-0 z-10 flex items-center justify-end rounded-md bg-transparent pr-1 text-neutral-400 transition hover:bg-brand-50/50 hover:text-brand-700"
        title="Já gravado. Clique para o responsável liberar."
      >
        <Lock size={13} />
      </button>
    </div>
  );
}
