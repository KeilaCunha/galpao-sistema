import type { DestinoEntrada, LinhaPlanilha } from "../types";
import { destinoEhSobra, ehTomate, qtdDestino, resumoFeitaTomate, tipoEhPerda } from "./classificacao";
import { addDays } from "./format";

/** Só conta como lançado quando tem quantidade ou motivo — cliente sozinho é rascunho. */
export function destinoPersistivel(destino: DestinoEntrada): boolean {
  if (destino.motivo?.trim()) return true;
  return destinoTemQuantidade(destino);
}

/** Destino com caixa de verdade, o que aparece na folha. */
export function destinoTemQuantidade(destino: DestinoEntrada): boolean {
  return (qtdDestino(destino) ?? 0) > 0;
}

/** Perda digitada como zero: a anotação some. O destino gravado continua. */
export function destinosVisiveis(destinos: DestinoEntrada[], feitaPerda?: number | null): DestinoEntrada[] {
  if (feitaPerda !== 0) return destinos;
  return destinos.flatMap((destino) => {
    if (tipoEhPerda(destino.tipo)) return [];
    if ((destino.perda ?? 0) > 0) return [{ ...destino, perda: null }];
    return [destino];
  });
}

export interface ResumoDestino {
  /** Soma das quantidades "boa" de todos os destinos */
  boa: number;
  /** Soma das quantidades "fraca" de todos os destinos */
  fraca: number;
  /** Soma das perdas alocadas */
  perda: number;
  /** Total geral (boa + fraca + perda) */
  total: number;
}

/**
 * Soma automaticamente as quantidades boa/fraca de todos os destinos (clientes)
 * informados para uma linha da planilha. Essa soma alimenta a coluna "Qtd. feita".
 */
export function resumoDestinos(destinos: DestinoEntrada[]): ResumoDestino {
  let boa = 0;
  let fraca = 0;
  let perda = 0;

  for (const destino of destinos) {
    boa += destino.boa ?? 0;
    fraca += destino.fraca ?? 0;
    perda += destino.perda ?? 0;
  }

  return { boa, fraca, perda, total: boa + fraca + perda };
}

/**
 * Qtd feita: só venda e perda. Sobra não entra como carga boa — vai para o estoque do outro dia.
 * O total inclui a sobra só para o status (completo / falta fazer).
 */
export function resumoAlocado(destinos: DestinoEntrada[], _qtd: number | null): ResumoDestino {
  const vendas: DestinoEntrada[] = [];
  const reservas: DestinoEntrada[] = [];
  for (const destino of destinos) {
    if (destinoEhSobra(destino)) reservas.push(destino);
    else vendas.push(destino);
  }
  const venda = resumoDestinos(vendas);
  const reserva = resumoDestinos(reservas);
  return {
    boa: venda.boa,
    fraca: venda.fraca,
    perda: venda.perda,
    total: venda.total + reserva.total,
  };
}

/**
 * Soma o resumo (boa/fraca) de uma linha **incluindo o que foi resolvido nos dias seguintes**,
 * seguindo a cadeia de sobras (linha -> sobra do dia seguinte -> sobra do dia seguinte...).
 *
 * Isso faz com que, se no dia 21 o funcionário vender toda a sobra que ficou do dia 20,
 * a linha original do dia 20 passe a aparecer como "Completo" automaticamente — o que foi
 * feito depois é descontado/abatido na linha de origem, sem precisar editar nada no dia 20.
 */
export function resumoComCadeia(
  getLinhas: (data: string) => LinhaPlanilha[],
  data: string,
  linha: LinhaPlanilha,
): ResumoDestino {
  let boa = 0;
  let fraca = 0;
  let perda = 0;

  let linhaAtual: LinhaPlanilha = linha;
  let dataAtual = data;
  const visitados = new Set<string>();

  while (!visitados.has(linhaAtual.id)) {
    visitados.add(linhaAtual.id);

    const proprio = resumoDestinos(linhaAtual.destinos);
    boa += proprio.boa;
    fraca += proprio.fraca;
    perda += proprio.perda;

    const proximaData = addDays(dataAtual, 1);
    const continuacao = getLinhas(proximaData).find((l) => l.origemLinhaId === linhaAtual.id);
    if (!continuacao) break;

    linhaAtual = continuacao;
    dataAtual = proximaData;
  }

  return { boa, fraca, perda, total: boa + fraca + perda };
}

/**
 * Encontra a "ponta" da cadeia de sobras de uma linha: a linha (e o dia) mais recente
 * ainda em aberto, seguindo sobra -> sobra do dia seguinte -> sobra do dia seguinte...
 * É nesta linha que o funcionário deve informar o destino para resolver a sobra.
 */
export function pontaDaCadeia(
  getLinhas: (data: string) => LinhaPlanilha[],
  data: string,
  linha: LinhaPlanilha,
): { data: string; linha: LinhaPlanilha } {
  let linhaAtual = linha;
  let dataAtual = data;
  const visitados = new Set<string>();

  while (!visitados.has(linhaAtual.id)) {
    visitados.add(linhaAtual.id);
    const proximaData = addDays(dataAtual, 1);
    const continuacao = getLinhas(proximaData).find((l) => l.origemLinhaId === linhaAtual.id);
    if (!continuacao) break;
    linhaAtual = continuacao;
    dataAtual = proximaData;
  }

  return { data: dataAtual, linha: linhaAtual };
}

/** Verifica se um destino possui alguma informação preenchida pelo funcionário */
export function destinoPossuiDados(destino: DestinoEntrada): boolean {
  return Boolean(destino.cliente.trim() || destino.boa !== null || destino.fraca !== null);
}

export type StatusQtdFeita = "vazio" | "sem-meta" | "parcial" | "completo" | "excedente";

/**
 * Classifica a situação da "Qtd. feita" de uma linha, comparando a soma dos
 * destinos com a quantidade (Qtd.) informada:
 * - "vazio": nenhum destino preenchido ainda.
 * - "sem-meta": há destinos, mas a Qtd. não foi informada (não dá para saber se sobrou algo).
 * - "parcial": a soma dos destinos é menor que a Qtd. — sobrou quantidade para distribuir.
 * - "completo": a soma dos destinos bate exatamente com a Qtd.
 * - "excedente": a soma dos destinos é maior que a Qtd. informada (possível erro de digitação).
 */
export function statusQtdFeita(qtd: number | null, resumo: ResumoDestino): StatusQtdFeita {
  if (resumo.total === 0) return "vazio";
  if (qtd === null) return "sem-meta";
  if (resumo.total === qtd) return "completo";
  if (resumo.total > qtd) return "excedente";
  return "parcial";
}

/** Dia fechado: cada carga com qtd já foi feita. Extra na sobra do outro dia não impede. */
export function diaTudoFeito(linhas: LinhaPlanilha[]): boolean {
  const cargas = linhas.filter((linha) => (linha.qtd ?? 0) > 0);
  if (cargas.length === 0) return false;
  return cargas.every((linha) => {
    const status = statusQtdFeita(linha.qtd, resumoQtdFeita(linha));
    return status === "completo" || status === "excedente";
  });
}

/** Calcula a quantidade que ainda falta distribuir (sobra) em relação à Qtd. informada */
export function calcularSobra(qtd: number | null, resumo: ResumoDestino): number {
  if (qtd === null) return 0;
  const diferenca = qtd - resumo.total;
  return diferenca > 0 ? diferenca : 0;
}

/** Caixas a mais. Sobra destinada é o mesmo extra — não soma com o que já aparece na qtd feita. */
export function calcularRendimento(qtd: number | null, resumo: ResumoDestino, reserva = 0): number {
  if (qtd === null) return 0;
  const extraFeita = Math.max(0, resumo.boa + resumo.fraca - qtd);
  return Math.max(extraFeita, reserva);
}

export function temAjusteFeita(linha: {
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
}): boolean {
  return linha.feitaBoa != null || linha.feitaAa != null || linha.feitaA != null || linha.feitaFraca != null || linha.feitaPerda != null;
}

export interface ClassesFeitaTomate {
  bom: number;
  aa: number;
  a: number;
  fr: number;
  perda: number;
}

/** Cada classe do tomate. null mantém o número dos destinos. Digitar troca só aquela classe. */
export function classesFeitaTomate(linha: {
  destinos: DestinoEntrada[];
  qtd: number | null;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
  rendimentoExtra?: number;
}): ClassesFeitaTomate {
  const reserva = linha.destinos
    .filter((destino) => destinoEhSobra(destino))
    .reduce((soma, destino) => soma + Math.max(0, qtdDestino(destino) ?? 0), 0);
  const extra = Math.max(0, (linha.rendimentoExtra ?? 0) - reserva);
  const base = resumoFeitaTomate(linha.destinos, linha.qtd);
  return {
    bom: linha.feitaBoa != null ? linha.feitaBoa : base.bom + extra,
    aa: linha.feitaAa != null ? linha.feitaAa : base.aa,
    a: linha.feitaA != null ? linha.feitaA : base.a,
    fr: linha.feitaFraca != null ? linha.feitaFraca : base.fr,
    perda: linha.feitaPerda != null ? linha.feitaPerda : base.perda,
  };
}

/** Qtd feita na tela: destinos, mais o que o administrador digitou. */
export function resumoQtdFeita(linha: {
  mercadoria?: string;
  destinos: DestinoEntrada[];
  qtd: number | null;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
  rendimentoExtra?: number;
}): ResumoDestino {
  if (ehTomate(linha.mercadoria ?? "") && temAjusteFeita(linha)) {
    const feita = classesFeitaTomate(linha);
    const boa = feita.bom + feita.aa + feita.a;
    return { boa, fraca: feita.fr, perda: feita.perda, total: boa + feita.fr + feita.perda };
  }
  const base = resumoAlocado(linha.destinos, linha.qtd);
  const reserva = Math.max(0, base.total - base.boa - base.fraca - base.perda);
  const extra = Math.max(0, (linha.rendimentoExtra ?? 0) - reserva);
  if (temAjusteFeita(linha)) {
    const boa = linha.feitaBoa != null ? linha.feitaBoa : base.boa + extra;
    const fraca = linha.feitaFraca ?? base.fraca;
    const perda = linha.feitaPerda ?? base.perda;
    return { boa, fraca, perda, total: boa + fraca + perda };
  }
  const boa = base.boa + extra;
  return { boa, fraca: base.fraca, perda: base.perda, total: boa + base.fraca + base.perda };
}

/** Extra que rendeu além da qtd e além do que já está nos destinos. Não mexe na qtd recebida. */
export function extraDeFeita(
  qtd: number | null,
  destinos: DestinoEntrada[],
  boa: number | null,
  fraca: number | null,
): number {
  const base = resumoAlocado(destinos, qtd);
  const reserva = Math.max(0, base.total - base.boa - base.fraca - base.perda);
  const feitoBoa = boa ?? base.boa;
  const feitoFraca = fraca ?? base.fraca;
  const feito = feitoBoa + feitoFraca;
  const teto = Math.max(qtd ?? 0, base.boa + base.fraca + reserva);
  return Math.max(0, feito - teto);
}

export interface ParteFeitoFolha {
  n: number;
  sup?: string;
  perda?: boolean;
}

export function partesFeitoFolha(linha: {
  mercadoria: string;
  destinos: DestinoEntrada[];
  qtd: number | null;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
  rendimentoExtra?: number;
}): ParteFeitoFolha[] {
  if (ehTomate(linha.mercadoria)) {
    const feita = classesFeitaTomate(linha);
    const partes: ParteFeitoFolha[] = [];
    if (feita.bom > 0) partes.push({ n: feita.bom });
    if (feita.aa > 0) partes.push({ n: feita.aa, sup: "aa" });
    if (feita.a > 0) partes.push({ n: feita.a, sup: "a" });
    if (feita.fr > 0) partes.push({ n: feita.fr, sup: "fr" });
    if (feita.perda > 0) partes.push({ n: feita.perda, perda: true });
    return partes;
  }

  const resumo = resumoQtdFeita(linha);
  if (resumo.boa <= 0 && resumo.fraca <= 0 && resumo.perda <= 0) return [];
  const partes: ParteFeitoFolha[] = [{ n: resumo.boa }];
  if (resumo.fraca > 0) partes.push({ n: resumo.fraca, sup: "fr" });
  if (resumo.perda > 0) partes.push({ n: resumo.perda, perda: true });
  return partes;
}

/** Quantidade de cada preço, na mesma ordem da qtd feita. */
export function qtdsPrecoDaFeita(linha: {
  mercadoria: string;
  destinos: DestinoEntrada[];
  qtd: number | null;
  feitaBoa?: number | null;
  feitaAa?: number | null;
  feitaA?: number | null;
  feitaFraca?: number | null;
  feitaPerda?: number | null;
  rendimentoExtra?: number;
}): { boa: number; aa: number; a: number; fraca: number; perda: number } {
  const partes = partesFeitoFolha(linha);
  const soma = (cabe: (parte: ParteFeitoFolha) => boolean) =>
    partes.filter(cabe).reduce((total, parte) => total + parte.n, 0);
  return {
    boa: soma((parte) => !parte.sup && !parte.perda),
    aa: soma((parte) => parte.sup === "aa"),
    a: soma((parte) => parte.sup === "a"),
    fraca: soma((parte) => parte.sup === "fr"),
    perda: soma((parte) => parte.perda === true),
  };
}

export function partesFeitoTotais(boa: number, fraca: number, perda: number): ParteFeitoFolha[] {
  if (boa <= 0 && fraca <= 0 && perda <= 0) return [];
  const partes: ParteFeitoFolha[] = [{ n: boa }];
  if (fraca > 0) partes.push({ n: fraca, sup: "fr" });
  if (perda > 0) partes.push({ n: perda, perda: true });
  return partes;
}
