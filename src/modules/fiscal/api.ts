import { api, baixarArquivo } from "../../api/http";
import type { DestinatarioFiscal, EmitenteFiscal, NotaFiscalResumo, PainelFiscal, ProdutoFiscal, StatusSefaz } from "./tipos";

export function carregarPainel(data: string) {
  return api.get<PainelFiscal>(`/fiscal/painel?data=${data}`);
}

export function salvarEmitente(emitente: EmitenteFiscal) {
  return api.put<EmitenteFiscal>("/fiscal/emitente", emitente);
}

export function salvarProduto(produto: ProdutoFiscal) {
  return api.put<ProdutoFiscal>("/fiscal/produtos", produto);
}

export function consultarStatusSefaz() {
  return api.get<StatusSefaz>("/fiscal/status");
}

export function emitirNota(body: { data: string; datas: string[]; cliente: string; destinatario: DestinatarioFiscal }) {
  return api.post<NotaFiscalResumo>("/fiscal/notas", body);
}

export function consultarNota(id: string) {
  return api.post<NotaFiscalResumo>(`/fiscal/notas/${id}/consultar`);
}

export function cancelarNota(id: string, justificativa: string) {
  return api.post<NotaFiscalResumo>(`/fiscal/notas/${id}/cancelar`, { justificativa });
}

export function cartaCorrecao(id: string, correcao: string) {
  return api.post<{ cstat: string; motivo: string }>(`/fiscal/notas/${id}/carta`, { correcao });
}

export function inutilizarFaixa(body: { serie: number; numeroIni: number; numeroFim: number; justificativa: string }) {
  return api.post<{ cstat: string; motivo: string }>("/fiscal/inutilizar", body);
}

export function baixarDanfe(id: string, chave: string) {
  return baixarArquivo(`/fiscal/notas/${id}/danfe`, `DANFE-${chave || id}.pdf`);
}

export function baixarXml(id: string, chave: string) {
  return baixarArquivo(`/fiscal/notas/${id}/xml`, `procNFe-${chave || id}.xml`);
}

export function lancarEntrada(body: { data: string; descricao: string; valor: number; cliente?: string }) {
  return api.post("/financeiro/lancamentos", body);
}

export function apagarEntrada(id: string) {
  return api.delete(`/financeiro/lancamentos/${id}`);
}

export function salvarPrecoCaixa(body: { data: string; mercadoria: string; valor: number | null }) {
  return api.put<{ data: string; mercadoria: string; valor: number } | null>("/fiscal/precos", body);
}

export function enviarParaFinanceiro(body: { cliente: string; datas: string[] }) {
  return api.post<{ cliente: string; data: string; valor: number; recebido: boolean }[]>("/fiscal/financeiro", body);
}

export function definirRecebimento(body: { cliente: string; datas: string[]; recebido: boolean }) {
  return api.put<{ cliente: string; data: string; recebido: boolean }[]>("/fiscal/recebimento", body);
}

export function listarPagamentos() {
  return api.get<NotaFiscalResumo[]>("/fiscal/pagamentos");
}
