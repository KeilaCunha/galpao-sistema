import type { EntradaLancamento } from "../../types";
import { destinoEhSobra, tipoEhPerda } from "../../utils/classificacao";

export interface ItemNotaDia {
  mercadoria: string;
  quantidade: number;
}

export interface NotaDia {
  data: string;
  caixas: number;
  itens: ItemNotaDia[];
}

export interface ClienteSaida {
  cliente: string;
  notas: NotaDia[];
}

export interface ValorCaixa {
  data: string;
  mercadoria: string;
  valor: number;
}

/** Preço vigente na data: o gravado naquele dia ou o último anterior. */
export function valorCaixaNaData(precos: ValorCaixa[], data: string, mercadoria: string): number | null {
  const chave = mercadoria.trim().toLocaleLowerCase("pt-BR");
  const dia = data.slice(0, 10);
  const achados = precos
    .filter((item) => item.mercadoria.trim().toLocaleLowerCase("pt-BR") === chave && item.data.slice(0, 10) <= dia)
    .sort((a, b) => b.data.localeCompare(a.data));
  return achados[0]?.valor ?? null;
}

/** Mercadorias que entraram ou saíram nesse dia. */
export function produtosDoDia(entradas: EntradaLancamento[], dia: string): string[] {
  const nomes = new Map<string, string>();
  const data = dia.slice(0, 10);
  for (const entrada of entradas) {
    const mercadoria = entrada.mercadoria?.trim();
    if (!mercadoria) continue;
    const noDia = entrada.data.slice(0, 10) === data
      || (entrada.destinos ?? []).some((destino) => (destino.data || entrada.data).slice(0, 10) === data);
    if (!noDia) continue;
    nomes.set(mercadoria.toLocaleLowerCase("pt-BR"), mercadoria);
  }
  return [...nomes.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function chave(valor: string) {
  return valor.trim().toLocaleLowerCase("pt-BR");
}

/** Cada dia com destino vira uma nota. O cliente aparece assim que o destino é lançado na folha. */
export function montarClientesSaida(entradas: EntradaLancamento[]): ClienteSaida[] {
  const clientes = new Map<string, { cliente: string; dias: Map<string, Map<string, ItemNotaDia>> }>();

  for (const entrada of entradas) {
    for (const destino of entrada.destinos ?? []) {
      if (destinoEhSobra(destino) || tipoEhPerda(destino.tipo)) continue;
      const nome = destino.cliente?.trim();
      if (!nome) continue;
      const quantidade = (destino.boa ?? 0) + (destino.fraca ?? 0);
      if (quantidade <= 0) continue;
      const data = (destino.data || entrada.data).slice(0, 10);
      const mercadoria = (entrada.mercadoria || "Mercadoria").trim();
      const idCliente = chave(nome);
      const cliente = clientes.get(idCliente) ?? { cliente: nome, dias: new Map() };
      const dia = cliente.dias.get(data) ?? new Map<string, ItemNotaDia>();
      const idItem = chave(mercadoria);
      const atual = dia.get(idItem);
      if (atual) atual.quantidade += quantidade;
      else dia.set(idItem, { mercadoria, quantidade });
      cliente.dias.set(data, dia);
      clientes.set(idCliente, cliente);
    }
  }

  return [...clientes.values()]
    .map((cliente) => ({
      cliente: cliente.cliente,
      notas: [...cliente.dias.entries()]
        .map(([data, itens]) => {
          const lista = [...itens.values()];
          return {
            data,
            itens: lista,
            caixas: lista.reduce((soma, item) => soma + item.quantidade, 0),
          };
        })
        .sort((a, b) => b.data.localeCompare(a.data)),
    }))
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
}
