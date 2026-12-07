import type { DestinoEntrada, LinhaPlanilha } from "../../types";
import { abrevTipo, destinoEhSobra, rotuloClasseSobra, tipoEhPerda } from "../../utils/classificacao";
import { destinoTemQuantidade } from "../../utils/destino";
import { formatDateLong, weekdayLabel } from "../../utils/format";
import { tipoCaixaDaEntrada } from "../../utils/caixas";
import { Modal } from "../ui/Modal";

interface ResumoCargaModalProps {
  open: boolean;
  data: string;
  linha: LinhaPlanilha | null;
  onClose: () => void;
}

export function ResumoCargaModal({ open, data, linha, onClose }: ResumoCargaModalProps) {
  if (!linha) return null;
  const grupos = agruparPorData(linha.destinos, data);
  const qtd = linha.qtd ?? 0;
  const titulo =
    [linha.produtor.trim(), formatDateLong(data), linha.mercadoria.trim()].filter(Boolean).join(" · ") || "Carga";
  const caixa = tipoCaixaDaEntrada(linha);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={titulo}
      description={`${qtd} ${qtd === 1 ? "caixa" : "caixas"} · ${caixa}`}
    >
      {grupos.length === 0 ? (
        <p className="text-sm text-neutral-500">Essa carga ainda não tem destino anotado.</p>
      ) : (
        <div className="space-y-4">
          {grupos.map(([dia, destinos]) => {
            const daSobra = veioDaSobra(dia, data, destinos);
            return (
            <section key={dia}>
              <h3 className="flex flex-wrap items-center gap-1.5 text-xs font-semibold tracking-wide text-neutral-400">
                {daSobra && (
                  <span className="rounded bg-warning-50 px-1.5 py-0.5 font-bold uppercase text-warning-700">
                    da sobra
                  </span>
                )}
                <span className="uppercase">
                  {weekdayLabel(dia)} · {formatDateLong(dia)}
                </span>
              </h3>
              <ul className="mt-1.5 divide-y divide-neutral-100">
                {destinos.map((destino) => (
                  <li key={destino.id} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="min-w-0">
                      <span className="text-sm font-medium text-neutral-800">{nomeDoDestino(destino)}</span>
                      {destino.motivo?.trim() && (
                        <span className="mt-0.5 block text-xs text-neutral-500">{destino.motivo.trim()}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-neutral-700">{textoQuantidade(destino)}</span>
                  </li>
                ))}
              </ul>
            </section>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function agruparPorData(destinos: DestinoEntrada[], dataFolha: string): [string, DestinoEntrada[]][] {
  const mapa = new Map<string, DestinoEntrada[]>();
  for (const destino of destinos) {
    if (!destinoTemQuantidade(destino) && !(destino.perda ?? 0)) continue;
    const dia = destino.data || dataFolha;
    const lista = mapa.get(dia) ?? [];
    lista.push(destino);
    mapa.set(dia, lista);
  }
  return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** Venda feita depois, a partir do que ficou no estoque. A marca fica na frente do dia. */
function veioDaSobra(dia: string, chegada: string, destinos: DestinoEntrada[]): boolean {
  if (destinos.some((destino) => destino.origem === "estoque" && !destinoEhSobra(destino))) return true;
  return dia > chegada && destinos.some((destino) => !destinoEhSobra(destino));
}

function nomeDoDestino(destino: DestinoEntrada): string {
  if (destinoEhSobra(destino)) return "Ficou no estoque";
  if (tipoEhPerda(destino.tipo) || (!(destino.cliente ?? "").trim() && (destino.perda ?? 0) > 0)) return "Perda";
  return destino.cliente.trim() || "Sem cliente";
}

function textoQuantidade(destino: DestinoEntrada): string {
  if (destinoEhSobra(destino)) {
    const qtd = (destino.boa ?? 0) + (destino.fraca ?? 0);
    const classe = rotuloClasseSobra(destino.tipo);
    if (classe) return `${qtd} ${classe}`;
    const fraca = (destino.fraca ?? 0) > 0 && !(destino.boa ?? 0);
    return `${qtd}${fraca ? " fraca" : ""}`;
  }
  const partes: string[] = [];
  const tipo = abrevTipo(destino.tipo);
  if ((destino.boa ?? 0) > 0) partes.push(tipo ? `${destino.boa} ${tipo}` : `${destino.boa}`);
  if ((destino.fraca ?? 0) > 0) partes.push(`${destino.fraca} fraca`);
  if ((destino.perda ?? 0) > 0) partes.push(`${destino.perda} perda`);
  return partes.join(" · ");
}
