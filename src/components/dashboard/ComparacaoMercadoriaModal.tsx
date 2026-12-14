import { FileDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { EntradaLancamento, PedidoCliente } from "../../types";
import { montarComparacaoMercadoria, type LinhaComparacaoMercadoria } from "../../utils/pedido";
import { imprimirComparacaoMercadoria } from "../../utils/relatorioPdf";
import { usePlanilha } from "../../context/PlanilhaContext";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

interface ComparacaoMercadoriaModalProps {
  open: boolean;
  data: string;
  entradas: EntradaLancamento[];
  pedidos: PedidoCliente[];
  onClose: () => void;
}

export function ComparacaoMercadoriaModal({
  open,
  data,
  entradas,
  pedidos,
  onClose,
}: ComparacaoMercadoriaModalProps) {
  const [busca, setBusca] = useState("");
  const [gerando, setGerando] = useState(false);
  const { atualizarAgora } = usePlanilha();
  const linhas = useMemo(
    () => (open ? montarComparacaoMercadoria(entradas, pedidos, data) : []),
    [open, entradas, pedidos, data],
  );
  const filtradas = useMemo(() => {
    const termo = busca.trim();
    if (!termo) return linhas;
    return linhas.filter((linha) => incluiBusca(linha.mercadoria, termo));
  }, [linhas, busca]);
  const totais = useMemo(
    () =>
      filtradas.reduce(
        (acc, linha) => ({
          estoque: acc.estoque + linha.estoque,
          veio: acc.veio + linha.veio,
          pedido: acc.pedido + linha.pedido,
        }),
        { estoque: 0, veio: 0, pedido: 0 },
      ),
    [filtradas],
  );

  return (
    <Modal
      open={open}
      onClose={() => {
        setBusca("");
        onClose();
      }}
      title="Comparar mercadorias"
      description="Estoque da manhã, o que chegou na folha e o pedido dos clientes neste dia."
      size="lg"
    >
      {linhas.length === 0 ? (
        <p className="py-8 text-center text-sm text-neutral-500">
          Ainda não tem carga nem pedido neste dia.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative block min-w-[12rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" size={15} />
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Pesquisar mercadoria, tipo abobrinha"
                className="h-10 w-full rounded-lg border border-neutral-200 bg-neutral-50 pl-9 pr-3 text-sm font-medium text-neutral-700 placeholder:font-normal placeholder:text-neutral-400 outline-none transition focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-200"
              />
            </label>
            <Button
              icon={<FileDown size={16} />}
              disabled={filtradas.length === 0 || gerando}
              onClick={() => {
                void (async () => {
                  if (gerando) return;
                  setGerando(true);
                  try {
                    const fresco = await atualizarAgora();
                    const linhas = montarComparacaoMercadoria(fresco.entradas, fresco.pedidos, data);
                    const termo = busca.trim();
                    const lista = termo ? linhas.filter((linha) => incluiBusca(linha.mercadoria, termo)) : linhas;
                    if (lista.length === 0) return;
                    imprimirComparacaoMercadoria(lista, data);
                  } finally {
                    setGerando(false);
                  }
                })();
              }}
            >
              Gerar PDF
            </Button>
          </div>
          {filtradas.length === 0 ? (
            <p className="py-6 text-center text-sm text-neutral-500">Nenhuma mercadoria com esse nome.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-200">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-neutral-50">
                    <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">
                      Mercadoria
                    </th>
                    <th className="w-20 px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-neutral-400">
                      Estoque
                    </th>
                    <th className="w-20 px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-neutral-400">
                      Veio
                    </th>
                    <th className="w-20 px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-neutral-400">
                      Pedido
                    </th>
                    <th className="w-28 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">
                      Situação
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((linha) => (
                    <tr key={linha.mercadoria} className="border-t border-neutral-100">
                      <td className="px-3 py-2.5 font-semibold text-neutral-800">{linha.mercadoria}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-neutral-700">{linha.estoque || "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-neutral-700">{linha.veio || "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-neutral-700">{linha.pedido || "—"}</td>
                      <td className="px-3 py-2.5">
                        <Situacao linha={linha} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-neutral-800">
                    <td className="px-3 py-2.5 font-bold text-neutral-800">Total</td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-neutral-800">
                      {totais.estoque}
                      <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                        Estoque
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-neutral-800">
                      {totais.veio}
                      <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                        Veio
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-neutral-800">
                      {totais.pedido}
                      <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                        Pedido
                      </span>
                    </td>
                    <td className="px-3 py-2.5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Situacao({ linha }: { linha: LinhaComparacaoMercadoria }) {
  if (linha.status === "bate") {
    return <span className="text-[11px] font-bold uppercase tracking-wide text-success-600">bate</span>;
  }
  if (linha.status === "falta") {
    return (
      <span className="text-[11px] font-bold uppercase tracking-wide text-warning-700">
        falta {Math.abs(linha.saldo)}
      </span>
    );
  }
  if (linha.status === "nao-chegou") {
    return <span className="text-[11px] font-bold uppercase tracking-wide text-danger-500">não chegou</span>;
  }
  if (linha.status === "do-estoque") {
    return <span className="text-[11px] font-bold uppercase tracking-wide text-brand-700">do estoque</span>;
  }
  if (linha.status === "sobra") {
    return (
      <span className="text-[11px] font-bold uppercase tracking-wide text-brand-700">
        sobra {linha.saldo}
      </span>
    );
  }
  return <span className="text-[11px] font-bold uppercase tracking-wide text-neutral-400">sem pedido</span>;
}

function incluiBusca(nome: string, termo: string): boolean {
  const a = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const b = termo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return a.includes(b);
}
