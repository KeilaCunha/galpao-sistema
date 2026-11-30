import type { EntradaLancamento } from "../types";
import { montarPorCliente, type ChipCliente } from "./pedido";

function semAcento(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function chaveCliente(nome: string): string {
  return semAcento(nome);
}

export type ItemCarregar = {
  chave: string;
  cliente: string;
  mercadoria: string;
  chip: ChipCliente;
};

export type ClienteCarregar = {
  cliente: string;
  itens: ItemCarregar[];
  total: number;
};

export function chaveCarregamento(
  data: string,
  cliente: string,
  mercadoria: string,
  chipChave: string,
): string {
  return `${data}::${semAcento(cliente)}::${semAcento(mercadoria)}::${chipChave}`;
}

/** Só o que saiu em destino no dia — perda e sobra ficam de fora. */
export function montarCarregamento(entradas: EntradaLancamento[], data: string): ClienteCarregar[] {
  return montarPorCliente(entradas, [], data)
    .map((grupo) => {
      const itens: ItemCarregar[] = [];
      for (const linha of grupo.itens) {
        for (const chip of linha.feito) {
          if (chip.qtd <= 0) continue;
          itens.push({
            chave: chaveCarregamento(data, grupo.cliente, linha.mercadoria, chip.chave),
            cliente: grupo.cliente,
            mercadoria: linha.mercadoria,
            chip,
          });
        }
      }
      return {
        cliente: grupo.cliente,
        itens,
        total: itens.reduce((soma, item) => soma + item.chip.qtd, 0),
      };
    })
    .filter((grupo) => grupo.itens.length > 0);
}

export function qtdCarregada(marcados: Record<string, number>, chave: string, maximo: number): number {
  const n = marcados[chave] ?? 0;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), maximo);
}

/** Ordem de subida: o 1º vai no fundo; o último fica na porta (primeiro a sair). */
export function ordenarClientes(clientes: ClienteCarregar[], ordem: string[]): ClienteCarregar[] {
  if (clientes.length <= 1) return clientes;
  const indice = new Map(ordem.map((nome, i) => [chaveCliente(nome), i]));
  return [...clientes].sort((a, b) => {
    const ia = indice.get(chaveCliente(a.cliente));
    const ib = indice.get(chaveCliente(b.cliente));
    if (ia == null && ib == null) return 0;
    if (ia == null) return 1;
    if (ib == null) return -1;
    return ia - ib;
  });
}

export function moverCliente(lista: ClienteCarregar[], origem: number, destino: number): ClienteCarregar[] {
  if (origem === destino) return lista;
  if (origem < 0 || destino < 0 || origem >= lista.length || destino >= lista.length) return lista;
  const proxima = [...lista];
  const [item] = proxima.splice(origem, 1);
  proxima.splice(destino, 0, item);
  return proxima;
}
