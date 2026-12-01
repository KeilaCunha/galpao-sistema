import { Check, ChevronDown, ChevronLeft, ChevronUp, Minus, Plus, Truck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePlanilha } from "../../context/PlanilhaContext";
import {
  montarCarregamento,
  moverCliente,
  ordenarClientes,
  qtdCarregada,
  type ClienteCarregar,
  type ItemCarregar,
} from "../../utils/carregamento";
import { useLocalStorageState } from "../../utils/storage";

function rotuloChip(item: ItemCarregar): string {
  const extra = item.chip.label?.trim();
  if (item.chip.fraco) return extra && extra !== "fraco" ? `${extra} FR` : "FR";
  return extra ?? "";
}

function somarCarregado(cliente: ClienteCarregar, marcados: Record<string, number>): number {
  return cliente.itens.reduce(
    (soma, item) => soma + qtdCarregada(marcados, item.chave, item.chip.qtd),
    0,
  );
}

function rotuloPosicao(indice: number, total: number): string {
  if (indice < 0 || total <= 0) return "";
  if (total === 1) return "1º a subir";
  if (indice === 0) return "1º a subir · fundo do caminhão";
  if (indice === total - 1) return `${total}º a subir · porta · sai primeiro`;
  return `${indice + 1}º a subir`;
}

export function CarregamentoPainel({ data }: { data: string }) {
  const { entradas } = usePlanilha();
  const lancados = useMemo(() => montarCarregamento(entradas, data), [entradas, data]);
  const [marcados, setMarcados] = useLocalStorageState<Record<string, number>>("carregamento-v1", {});
  const [ordens, setOrdens] = useLocalStorageState<Record<string, string[]>>("carregamento-ordem-v1", {});
  const [clienteAberto, setClienteAberto] = useState<string | null>(null);

  const clientes = useMemo(() => ordenarClientes(lancados, ordens[data] ?? []), [lancados, ordens, data]);

  useEffect(() => {
    if (clienteAberto && clientes.some((grupo) => grupo.cliente === clienteAberto)) return;
    setClienteAberto(null);
  }, [clienteAberto, clientes]);

  const grupo = clientes.find((item) => item.cliente === clienteAberto) ?? null;
  const posicaoGrupo = grupo ? clientes.findIndex((item) => item.cliente === grupo.cliente) : -1;
  const totalDia = clientes.reduce((soma, item) => soma + item.total, 0);
  const carregadoDia = clientes.reduce((soma, item) => soma + somarCarregado(item, marcados), 0);
  const diaPronto = totalDia > 0 && carregadoDia >= totalDia;

  function gravarOrdem(lista: ClienteCarregar[]) {
    setOrdens((atual) => ({ ...atual, [data]: lista.map((item) => item.cliente) }));
  }

  function mover(indice: number, destino: number) {
    gravarOrdem(moverCliente(clientes, indice, destino));
  }

  function definir(chave: string, qtd: number, maximo: number) {
    const n = Math.max(0, Math.min(maximo, Math.round(qtd)));
    setMarcados((atual) => {
      if (n <= 0) {
        if (!(chave in atual)) return atual;
        const proximo = { ...atual };
        delete proximo[chave];
        return proximo;
      }
      if (atual[chave] === n) return atual;
      return { ...atual, [chave]: n };
    });
  }

  function marcarCliente(alvo: ClienteCarregar, completo: boolean) {
    setMarcados((atual) => {
      const proximo = { ...atual };
      for (const item of alvo.itens) {
        if (completo) proximo[item.chave] = item.chip.qtd;
        else delete proximo[item.chave];
      }
      return proximo;
    });
  }

  if (clientes.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <Truck size={40} className="text-neutral-300" />
        <p className="text-base font-medium text-neutral-500">Nada para carregar neste dia.</p>
        <p className="max-w-sm text-sm text-neutral-400">
          Lance o destino na folha — cliente e quantidade. Aqui aparece o que sobe no caminhão, tipo 7 chuchu, 4
          repolho.
        </p>
      </div>
    );
  }

  if (grupo) {
    const carregado = somarCarregado(grupo, marcados);
    const pronto = carregado >= grupo.total;
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setClienteAberto(null)}
            className="inline-flex min-h-12 items-center gap-1 rounded-xl px-2 text-base font-semibold text-brand-700 hover:bg-brand-50"
          >
            <ChevronLeft size={22} />
            Clientes
          </button>
          <button
            type="button"
            onClick={() => marcarCliente(grupo, !pronto)}
            className={`min-h-12 rounded-xl px-4 text-sm font-bold ${
              pronto
                ? "bg-success-50 text-success-700"
                : "border border-neutral-200 bg-white text-neutral-700"
            }`}
          >
            {pronto ? "Cliente carregado" : "Marcar tudo"}
          </button>
        </div>

        <div className={`rounded-2xl border px-4 py-4 ${pronto ? "border-success-500/30 bg-success-50" : "border-neutral-200 bg-white"}`}>
          <p className="text-2xl font-bold text-neutral-800">{grupo.cliente}</p>
          <p className="mt-1 text-sm font-semibold uppercase tracking-wide text-neutral-400">
            {carregado} / {grupo.total} cx · {rotuloPosicao(posicaoGrupo, clientes.length)}
          </p>
        </div>

        <div className="flex flex-col gap-3">
          {grupo.itens.map((item) => (
            <LinhaCarregar
              key={item.chave}
              item={item}
              carregado={qtdCarregada(marcados, item.chave, item.chip.qtd)}
              onDefinir={(qtd) => definir(item.chave, qtd, item.chip.qtd)}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={`rounded-2xl border px-4 py-4 ${diaPronto ? "border-success-500/30 bg-success-50" : "border-neutral-200 bg-white"}`}>
        <p className="text-[11px] font-bold uppercase tracking-widest text-neutral-400">Carregamento do caminhão</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-neutral-800">
          {carregadoDia} / {totalDia} cx
        </p>
        <p className="mt-1 text-sm text-neutral-500">
          {diaPronto
            ? "Tudo no caminhão neste dia."
            : "Monte a ordem: o 1º sobe primeiro e vai no fundo. Quem sai primeiro fica por último, perto da porta."}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {clientes.map((item, indice) => {
          const carregado = somarCarregado(item, marcados);
          const pronto = carregado >= item.total;
          const primeiro = indice === 0;
          const ultimo = indice === clientes.length - 1;
          return (
            <div
              key={item.cliente}
              className={`flex items-stretch gap-2 rounded-2xl border ${
                pronto ? "border-success-500/30 bg-success-50" : "border-neutral-200 bg-white"
              }`}
            >
              <button
                type="button"
                onClick={() => setClienteAberto(item.cliente)}
                className="flex min-h-[5.5rem] min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
              >
                <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-neutral-100">
                  <span className="text-lg font-bold tabular-nums leading-none text-neutral-800">{indice + 1}º</span>
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-xl font-bold text-neutral-800">{item.cliente}</span>
                    {pronto ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success-500 text-white">
                        <Check size={14} strokeWidth={2.8} />
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold uppercase tracking-wide text-neutral-400">
                    {carregado} / {item.total} cx
                    {primeiro ? " · fundo" : ultimo ? " · porta · sai primeiro" : ""}
                  </span>
                </span>
              </button>
              <div className="flex flex-col justify-center gap-1 py-2 pr-2">
                <button
                  type="button"
                  onClick={() => mover(indice, indice - 1)}
                  disabled={primeiro}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-700 disabled:opacity-25"
                  aria-label={`Subir ${item.cliente} na ordem`}
                >
                  <ChevronUp size={22} strokeWidth={2.6} />
                </button>
                <button
                  type="button"
                  onClick={() => mover(indice, indice + 1)}
                  disabled={ultimo}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-neutral-200 bg-white text-neutral-700 disabled:opacity-25"
                  aria-label={`Descer ${item.cliente} na ordem`}
                >
                  <ChevronDown size={22} strokeWidth={2.6} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LinhaCarregar({
  item,
  carregado,
  onDefinir,
}: {
  item: ItemCarregar;
  carregado: number;
  onDefinir: (qtd: number) => void;
}) {
  const alvo = item.chip.qtd;
  const pronto = carregado >= alvo;
  const extra = rotuloChip(item);

  return (
    <div
      className={`flex flex-col gap-3 rounded-2xl border px-4 py-4 sm:flex-row sm:items-center sm:justify-between ${
        pronto ? "border-success-500/30 bg-success-50" : "border-neutral-200 bg-white"
      }`}
    >
      <button
        type="button"
        onClick={() => onDefinir(pronto ? 0 : alvo)}
        className="flex min-h-14 flex-1 items-center gap-3 text-left"
      >
        <span
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
            pronto ? "bg-success-500 text-white" : "border-2 border-neutral-300 text-transparent"
          }`}
        >
          <Check size={22} strokeWidth={3} />
        </span>
        <span>
          <span className="block text-2xl font-bold leading-tight text-neutral-800">{item.mercadoria}</span>
          {extra ? (
            <span className={`text-sm font-bold uppercase ${item.chip.fraco ? "text-warning-700" : "text-neutral-400"}`}>
              {extra}
            </span>
          ) : null}
        </span>
      </button>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <button
          type="button"
          onClick={() => onDefinir(carregado - 1)}
          disabled={carregado <= 0}
          className="flex h-14 w-14 items-center justify-center rounded-2xl border border-neutral-200 bg-white text-neutral-700 disabled:opacity-30"
          aria-label="Tirar uma caixa"
        >
          <Minus size={26} strokeWidth={2.4} />
        </button>
        <p className="min-w-[5.5rem] text-center">
          <span className="block text-3xl font-bold tabular-nums text-neutral-800">{carregado}</span>
          <span className="text-xs font-semibold uppercase tracking-wide text-neutral-400">de {alvo}</span>
        </p>
        <button
          type="button"
          onClick={() => onDefinir(carregado + 1)}
          disabled={carregado >= alvo}
          className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white disabled:opacity-30"
          aria-label="Subir uma caixa"
        >
          <Plus size={26} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}
