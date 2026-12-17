import { Check, FileDown, HardDriveDownload, Pencil } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { baixarBackup } from "../../api/http";
import { AutorizarModal } from "../auth/AutorizarModal";
import { CampoTravado } from "../auth/CampoTravado";
import { useAuth } from "../../context/AuthContext";
import { useData } from "../../context/DataContext";
import { usePlanilha } from "../../context/PlanilhaContext";
import { useToast } from "../../context/ToastContext";
import { ehTomate } from "../../utils/classificacao";
import type { CampoTrava } from "../../utils/permissoes";
import { campoTravado, ehResponsavel } from "../../utils/permissoes";
import {
  calcularSobra,
  classesFeitaTomate,
  destinosVisiveis,
  extraDeFeita,
  partesFeitoFolha,
  partesFeitoTotais,
  qtdsPrecoDaFeita,
  resumoQtdFeita,
  statusQtdFeita,
  type ParteFeitoFolha,
} from "../../utils/destino";
import { formatDate, formatPreco, parsePreco, toISODate } from "../../utils/format";
import { aoTeclarPreco } from "../../utils/precoTecla";
import {
  montarRelatorioFornecedor,
  montarRelatorioOperacao,
  montarRelatorioSobra,
  type LinhaFornecedor,
  type RelatorioFornecedor,
} from "../../utils/relatorio";
import { imprimirRelatorioFornecedor, imprimirRelatorioOperacao, imprimirRelatorioSobra } from "../../utils/relatorioPdf";
import { Autocomplete } from "../ui/Autocomplete";
import { Button } from "../ui/Button";
import { DatePicker } from "../ui/DatePicker";
import { DestinoChips } from "./DestinoChips";

type TipoRelatorio = "operacao" | "fornecedor" | "sobra";

/** Número digitado só para imprimir. Não volta para a folha do dia. */
type AjusteImpressao = Partial<
  Pick<
    LinhaFornecedor,
    | "feitaBoa"
    | "feitaFraca"
    | "feitaAa"
    | "feitaA"
    | "feitaPerda"
    | "rendimentoExtra"
    | "preco"
    | "precoFraco"
    | "precoAa"
    | "precoA"
    | "precoPerda"
  >
>;

const CHAVE_AJUSTE_IMPRESSAO = "relatorio-impressao-v1";

function lerAjustesImpressao(): Record<string, AjusteImpressao> {
  try {
    const bruto = sessionStorage.getItem(CHAVE_AJUSTE_IMPRESSAO);
    if (!bruto) return {};
    const lido = JSON.parse(bruto) as unknown;
    if (!lido || typeof lido !== "object" || Array.isArray(lido)) return {};
    return lido as Record<string, AjusteImpressao>;
  } catch {
    return {};
  }
}
function aplicarAjustesImpressao(
  relatorio: RelatorioFornecedor,
  ajustes: Record<string, AjusteImpressao>,
): RelatorioFornecedor {
  if (Object.keys(ajustes).length === 0) return relatorio;
  const grupos = relatorio.grupos.map((grupo) => {
    let mudou = false;
    const linhas = grupo.linhas.map((linha) => {
      const ajuste = ajustes[linha.id];
      if (!ajuste) return linha;
      mudou = true;
      return { ...linha, ...ajuste };
    });
    if (!mudou) return grupo;
    let boa = 0;
    let fraca = 0;
    let perda = 0;
    for (const linha of linhas) {
      const resumo = resumoQtdFeita({
        mercadoria: linha.mercadoria,
        destinos: linha.destinosFeito,
        qtd: linha.veio,
        feitaBoa: linha.feitaBoa,
        feitaAa: linha.feitaAa,
        feitaA: linha.feitaA,
        feitaFraca: linha.feitaFraca,
        feitaPerda: linha.feitaPerda,
        rendimentoExtra: linha.rendimentoExtra,
      });
      boa += resumo.boa;
      fraca += resumo.fraca;
      perda += resumo.perda;
    }
    return { ...grupo, linhas, boa, fraca, perda };
  });
  return { ...relatorio, grupos };
}

export function RelatoriosPainel({ dia }: { dia: string }) {
  const { entradas, usandoBanco, atualizarAgora } = usePlanilha();
  const { fornecedores, produtos, clientes } = useData();
  const { showSuccess, showError } = useToast();
  const [baixando, setBaixando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [tipo, setTipo] = useState<TipoRelatorio>("operacao");
  const [de, setDe] = useState(dia);
  const [ate, setAte] = useState(dia);
  const [fornecedorSel, setFornecedorSel] = useState("");
  const [ajustesImpressao, setAjustesImpressao] = useState<Record<string, AjusteImpressao>>(lerAjustesImpressao);

  const inicio = de <= ate ? de : ate;
  const fim = de <= ate ? ate : de;

  const listaFornecedores = useMemo(
    () =>
      [...new Set(fornecedores.map((f) => f.nome.trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [fornecedores],
  );

  const entradasFiltradas = useMemo(() => {
    if (!fornecedorSel) return entradas;
    const alvo = fornecedorSel.toLowerCase();
    return entradas.filter((entrada) => (entrada.produtor.trim() || "Sem fornecedor").toLowerCase() === alvo);
  }, [entradas, fornecedorSel]);

  const operacao = useMemo(
    () => montarRelatorioOperacao(entradasFiltradas, inicio, fim),
    [entradasFiltradas, inicio, fim],
  );
  const fornecedor = useMemo(
    () => aplicarAjustesImpressao(montarRelatorioFornecedor(entradasFiltradas, inicio, fim), ajustesImpressao),
    [entradasFiltradas, inicio, fim, ajustesImpressao],
  );

  function ajustarImpressao(id: string, patch: AjusteImpressao) {
    setAjustesImpressao((prev) => {
      const proximo = { ...prev, [id]: { ...prev[id], ...patch } };
      sessionStorage.setItem(CHAVE_AJUSTE_IMPRESSAO, JSON.stringify(proximo));
      return proximo;
    });
  }
  const sobra = useMemo(
    () => montarRelatorioSobra(entradasFiltradas, ate, fornecedorSel || undefined),
    [entradasFiltradas, ate, fornecedorSel],
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          {tipo !== "sobra" && <DatePicker label="De" value={de} onChange={setDe} />}
          <DatePicker label={tipo === "sobra" ? "Posição em" : "Até"} value={ate} onChange={setAte} />

          <div className="w-[16rem]">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-400">Fornecedor</p>
            <Autocomplete
              tipoItem="fornecedor"
              value={fornecedorSel}
              onChange={setFornecedorSel}
              sugestoes={listaFornecedores}
              placeholder="Digite o nome"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Relatório</p>
            <div className="flex rounded-lg border border-neutral-200 p-1">
              <button
                type="button"
                onClick={() => setTipo("operacao")}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  tipo === "operacao" ? "bg-brand-600 text-white" : "text-neutral-500 hover:text-neutral-700"
                }`}
              >
                O que eu fiz
              </button>
              <button
                type="button"
                onClick={() => setTipo("fornecedor")}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  tipo === "fornecedor" ? "bg-brand-600 text-white" : "text-neutral-500 hover:text-neutral-700"
                }`}
              >
                Por fornecedor
              </button>
              <button
                type="button"
                onClick={() => setTipo("sobra")}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  tipo === "sobra" ? "bg-brand-600 text-white" : "text-neutral-500 hover:text-neutral-700"
                }`}
              >
                Sobra em estoque
              </button>
            </div>
          </div>

          <Button
            icon={<FileDown size={16} />}
            disabled={gerando}
            onClick={() => {
              void (async () => {
                if (gerando) return;
                setGerando(true);
                try {
                  const fresco = await atualizarAgora();
                  const alvo = fornecedorSel.toLowerCase();
                  const lista = !fornecedorSel
                    ? fresco.entradas
                    : fresco.entradas.filter(
                        (entrada) => (entrada.produtor.trim() || "Sem fornecedor").toLowerCase() === alvo,
                      );
                  if (tipo === "operacao") imprimirRelatorioOperacao(montarRelatorioOperacao(lista, inicio, fim));
                  else if (tipo === "fornecedor") {
                    imprimirRelatorioFornecedor(
                      aplicarAjustesImpressao(montarRelatorioFornecedor(lista, inicio, fim), ajustesImpressao),
                    );
                  }
                  else imprimirRelatorioSobra(montarRelatorioSobra(lista, ate, fornecedorSel || undefined));
                } finally {
                  setGerando(false);
                }
              })();
            }}
          >
            Gerar PDF
          </Button>
          <Button
            variant="outline"
            icon={<HardDriveDownload size={16} />}
            disabled={baixando}
            onClick={() => {
              void (async () => {
                setBaixando(true);
                const nome = `galpao-backup-${toISODate()}.json`;
                try {
                  if (usandoBanco) {
                    await baixarBackup(nome);
                  } else {
                    const blob = new Blob(
                      [
                        JSON.stringify(
                          {
                            geradoEm: new Date().toISOString(),
                            entradas: entradas.filter(
                              (entrada) =>
                                entrada.produtor.trim() ||
                                entrada.mercadoria.trim() ||
                                entrada.qtd ||
                                (entrada.destinos?.length ?? 0) > 0,
                            ),
                            fornecedores,
                            produtos,
                            clientes,
                          },
                          null,
                          2,
                        ),
                      ],
                      { type: "application/json" },
                    );
                    const link = document.createElement("a");
                    link.href = URL.createObjectURL(blob);
                    link.download = nome;
                    link.click();
                    URL.revokeObjectURL(link.href);
                  }
                  showSuccess("Cópia de segurança baixada. Guarde no OneDrive.");
                } catch {
                  showError("Não foi possível baixar a cópia de segurança.");
                } finally {
                  setBaixando(false);
                }
              })();
            }}
          >
            {baixando ? "Baixando…" : "Baixar backup"}
          </Button>
        </div>
        <p className="mt-3 text-xs text-neutral-400">
          {tipo === "sobra"
            ? "A sobra é o que ainda está no estoque nesse dia, igual na aba Sobras. Digite o fornecedor se quiser só o dele."
            : "Digite a data ou use as setas duplas do calendário para voltar um ano. Digite o fornecedor para filtrar. O backup guarda a folha inteira para reabrir depois."}
        </p>
        {fornecedorSel && tipo !== "sobra" && sobra.total > 0 ? (
          <button
            type="button"
            onClick={() => setTipo("sobra")}
            className="mt-2 text-left text-xs font-medium text-brand-700 hover:underline"
          >
            {fornecedorSel} ainda tem {sobra.total} cx em estoque — ver só a sobra
          </button>
        ) : null}
      </div>

      {tipo === "operacao" ? (
        <PreviewOperacao relatorio={operacao} />
      ) : tipo === "fornecedor" ? (
        <PreviewFornecedor relatorio={fornecedor} nome={fornecedorSel} onAjustar={ajustarImpressao} />
      ) : (
        <PreviewSobra relatorio={sobra} nome={fornecedorSel} />
      )}
    </div>
  );
}

function PreviewOperacao({ relatorio }: { relatorio: ReturnType<typeof montarRelatorioOperacao> }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card label="Recebido" value={relatorio.recebido} />
        <Card label="Feito bom" value={relatorio.feitoBom} cor="success" />
        <Card label="Feito fraco" value={relatorio.feitoFraco} cor="warning" />
        <Card label="Perda" value={relatorio.perda} cor="danger" />
      </div>

      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        <h3 className="border-b border-neutral-100 px-4 py-3 text-xs font-bold uppercase tracking-widest text-neutral-500">
          Por dia
        </h3>
        {relatorio.dias.length === 0 ? (
          <p className="px-4 py-8 text-sm text-neutral-400">Nenhum movimento neste período.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-neutral-50">
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Data</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase text-neutral-500">Recebido</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase text-success-600">Bom</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase text-warning-600">Fraco</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase text-neutral-500">Perda</th>
              </tr>
            </thead>
            <tbody>
              {relatorio.dias.map((item) => (
                <tr key={item.data} className="border-t border-neutral-100">
                  <td className="px-4 py-2.5 font-medium text-neutral-800">{formatDate(item.data)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{item.recebido}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-success-600">{item.feitoBom || "—"}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-warning-600">{item.feitoFraco || "—"}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{item.perda || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {relatorio.observacoes.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          <h3 className="border-b border-neutral-100 px-4 py-3 text-xs font-bold uppercase tracking-widest text-neutral-500">
            Observações
          </h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-neutral-50">
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Data</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Fornecedor</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Mercadoria</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Observação</th>
              </tr>
            </thead>
            <tbody>
              {relatorio.observacoes.map((item, i) => (
                <tr key={`${item.data}-${item.produtor}-${i}`} className="border-t border-neutral-100">
                  <td className="px-4 py-2.5 font-medium text-neutral-800">{formatDate(item.data)}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{item.produtor}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{item.mercadoria}</td>
                  <td className="px-4 py-2.5 text-neutral-700">{item.texto}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

function PreviewFornecedor({
  relatorio,
  nome,
  onAjustar,
}: {
  relatorio: ReturnType<typeof montarRelatorioFornecedor>;
  nome: string;
  onAjustar: (id: string, patch: AjusteImpressao) => void;
}) {
  const { updateEntrada, entradaGravada } = usePlanilha();
  const { usuario, travas, modoLivre, estaLiberado } = useAuth();
  const podeMarcarPago = ehResponsavel(usuario) || modoLivre;
  const podeEditarFeita = ehResponsavel(usuario) || modoLivre;
  const [editandoFeitaId, setEditandoFeitaId] = useState<string | null>(null);
  const [pedido, setPedido] = useState<{ id: string; campos: CampoTrava[] } | null>(null);

  function precoTravado(id: string) {
    return campoTravado({
      usuario,
      travas,
      gravada: entradaGravada(id),
      campo: "preco",
      liberado: estaLiberado(id, "preco"),
      modoLivre,
    });
  }

  if (relatorio.grupos.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-10 text-center text-sm text-neutral-400">
        {nome ? `Nenhuma carga de ${nome} neste período.` : "Nenhuma carga neste período."}
      </div>
    );
  }

  const feitoTotal = relatorio.grupos.reduce((soma, grupo) => soma + grupo.boa + grupo.fraca, 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <Card label="Caixas recebidas" value={relatorio.veio} />
        <Card label="Feito no dia" value={feitoTotal} />
      </div>
      {relatorio.grupos.map((grupo) => {
        const feitoGrupo = grupo.boa + grupo.fraca;
        return (
          <section key={grupo.produtor} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
            <div className="flex items-center justify-between border-b border-neutral-100 bg-neutral-50 px-4 py-3">
              <h3 className="text-sm font-bold text-neutral-800">{grupo.produtor}</h3>
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-400">
                {grupo.veio} veio · {feitoGrupo} feito
              </span>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="w-px whitespace-nowrap px-4 py-2.5 pr-2 text-left text-xs font-semibold uppercase text-neutral-500">
                    Mercadoria
                  </th>
                  <th className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">
                    Veio
                  </th>
                  <th className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">
                    Feito
                  </th>
                  <th className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">
                    Preço
                  </th>
                  <th className="border-l border-neutral-300 px-3 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">
                    Destino
                  </th>
                </tr>
              </thead>
              <tbody>
                {grupo.linhas.map((linha, i) => {
                  const mudaData = i > 0 && grupo.linhas[i - 1].data !== linha.data;
                  const destinosChip = destinosVisiveis(linha.destinos, linha.feitaPerda);
                  return (
                  <Fragment key={linha.id}>
                  {mudaData && (
                    <tr aria-hidden>
                      <td colSpan={5} className="h-0 border-t-[3px] border-neutral-900 p-0" />
                    </tr>
                  )}
                  <tr className={`border-t border-neutral-100${linha.pago ? " bg-[#b7e6c8] dark:bg-[#1f5c38]" : ""}`}>
                    <td className="w-px whitespace-nowrap px-4 py-2.5 pr-2 text-neutral-600">
                      <p className="flex items-center gap-2">
                        {podeMarcarPago && (
                          <button
                            type="button"
                            aria-pressed={Boolean(linha.pago)}
                            aria-label={linha.pago ? "Desmarcar pagamento" : "Marcar como pago"}
                            title={linha.pago ? "Este fornecedor já foi pago. Clique para desmarcar." : "Marcar que este fornecedor já foi pago"}
                            onClick={() => updateEntrada(linha.id, { pago: !linha.pago })}
                            className={
                              linha.pago
                                ? "shrink-0 rounded-md bg-success-600 px-2 py-1 text-xs font-semibold text-white"
                                : "shrink-0 rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-100"
                            }
                          >
                            Pago
                          </button>
                        )}
                        <span>
                          {linha.vendaDaSobra && (
                            <span className="mr-1.5 rounded bg-warning-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-warning-700">da sobra</span>
                          )}
                          <span className="font-bold text-neutral-900">{formatDate(linha.data)}</span>
                          {" · "}
                          {linha.mercadoria}
                        </span>
                      </p>
                      {linha.observacao ? <p className="mt-0.5 text-xs italic text-neutral-500">{linha.observacao}</p> : null}
                    </td>
                    <td className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left tabular-nums">{linha.veio}</td>
                    <td className="border-l border-neutral-300 px-3 py-2.5 text-left align-top">
                      <FeitoEditavel
                        linha={linha}
                        editando={podeEditarFeita && !linha.vendaDaSobra && editandoFeitaId === linha.id}
                        podeEditar={podeEditarFeita && !linha.vendaDaSobra}
                        onEditar={() => setEditandoFeitaId(linha.id)}
                        onPronto={() => setEditandoFeitaId(null)}
                        onGravar={(patch) => onAjustar(linha.id, patch)}
                      />
                    </td>
                    <td className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left">
                      <CampoTravado
                        travado={precoTravado(linha.id)}
                        onLiberar={() => setPedido({ id: linha.id, campos: ["preco"] })}
                      >
                        <PrecosDaFeita
                          {...qtdsPrecoDaFeita({
                            mercadoria: linha.mercadoria,
                            destinos: linha.destinosFeito,
                            qtd: linha.veio,
                            feitaBoa: linha.feitaBoa,
                            feitaAa: linha.feitaAa,
                            feitaA: linha.feitaA,
                            feitaFraca: linha.feitaFraca,
                            feitaPerda: linha.feitaPerda,
                            rendimentoExtra: linha.rendimentoExtra,
                          })}
                          preco={linha.preco}
                          precoAa={linha.precoAa}
                          precoA={linha.precoA}
                          precoFraco={linha.precoFraco}
                          precoPerda={linha.precoPerda}
                          onPreco={(preco) => onAjustar(linha.id, { preco })}
                          onPrecoAa={(precoAa) => onAjustar(linha.id, { precoAa })}
                          onPrecoA={(precoA) => onAjustar(linha.id, { precoA })}
                          onPrecoFraco={(precoFraco) => onAjustar(linha.id, { precoFraco })}
                          onPrecoPerda={(precoPerda) => onAjustar(linha.id, { precoPerda })}
                        />
                      </CampoTravado>
                    </td>
                    <td className="border-l border-neutral-300 px-3 py-2.5">
                      {destinosChip.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          <DestinoChips destinos={destinosChip} />
                        </div>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                  </tr>
                  </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-neutral-800">
                  <td className="w-px whitespace-nowrap px-4 py-2.5 pr-2 font-bold text-neutral-800">Total {grupo.produtor}</td>
                  <td className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left font-bold tabular-nums">{grupo.veio}</td>
                  <td className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5 text-left font-bold tabular-nums">
                    <MarcacaoFeito partes={partesFeitoTotais(grupo.boa, grupo.fraca, grupo.perda)} />
                  </td>
                  <td className="w-px whitespace-nowrap border-l border-neutral-300 px-3 py-2.5" />
                  <td className="border-l border-neutral-300 px-3 py-2.5" />
                </tr>
              </tfoot>
            </table>
          </section>
        );
      })}
      <AutorizarModal
        open={!!pedido}
        entradaId={pedido?.id ?? ""}
        campos={pedido?.campos ?? ["preco"]}
        onClose={() => setPedido(null)}
        onLiberou={() => setPedido(null)}
      />
    </div>
  );
}

function precoJaLancado(valor: number | null | undefined) {
  return valor != null && Number.isFinite(valor);
}

type MarcaPreco = "aa" | "a" | "fr" | "pd";

function PrecosDaFeita({
  boa,
  aa,
  a,
  fraca,
  perda,
  preco,
  precoAa,
  precoA,
  precoFraco,
  precoPerda,
  onPreco,
  onPrecoAa,
  onPrecoA,
  onPrecoFraco,
  onPrecoPerda,
}: {
  boa: number;
  aa: number;
  a: number;
  fraca: number;
  perda: number;
  preco: number | null | undefined;
  precoAa: number | null | undefined;
  precoA: number | null | undefined;
  precoFraco: number | null | undefined;
  precoPerda: number | null | undefined;
  onPreco: (valor: number | null) => void;
  onPrecoAa: (valor: number | null) => void;
  onPrecoA: (valor: number | null) => void;
  onPrecoFraco: (valor: number | null) => void;
  onPrecoPerda: (valor: number | null) => void;
}) {
  const mostraBom = boa > 0 || precoJaLancado(preco);
  const mostraAa = aa > 0 || precoJaLancado(precoAa);
  const mostraA = a > 0 || precoJaLancado(precoA);
  const mostraFraco = fraca > 0 || precoJaLancado(precoFraco);
  const mostraPerda = perda > 0 || precoJaLancado(precoPerda);
  if (!mostraBom && !mostraAa && !mostraA && !mostraFraco && !mostraPerda) {
    return <span className="text-neutral-300">—</span>;
  }
  return (
    <div className="flex flex-nowrap items-center gap-1">
      {mostraBom && <CampoPreco value={preco} onChange={onPreco} />}
      {mostraAa && <CampoPreco value={precoAa} onChange={onPrecoAa} marca="aa" />}
      {mostraA && <CampoPreco value={precoA} onChange={onPrecoA} marca="a" />}
      {mostraFraco && <CampoPreco value={precoFraco} onChange={onPrecoFraco} marca="fr" />}
      {mostraPerda && <CampoPreco value={precoPerda} onChange={onPrecoPerda} marca="pd" />}
    </div>
  );
}

function CampoPreco({
  value,
  onChange,
  marca,
}: {
  value: number | null | undefined;
  onChange: (valor: number | null) => void;
  marca?: MarcaPreco;
}) {
  const [texto, setTexto] = useState(() => formatPreco(value));
  const [focado, setFocado] = useState(false);

  useEffect(() => {
    if (!focado) setTexto(formatPreco(value));
  }, [value, focado]);

  const tom =
    marca === "pd" ? "text-danger-600" : marca === "fr" ? "text-warning-700" : marca === "aa" ? "text-brand-700" : marca === "a" ? "text-success-700" : "text-neutral-700";
  const tomMarca =
    marca === "pd" ? "text-danger-600" : marca === "fr" ? "text-warning-600" : marca === "aa" ? "text-brand-700" : marca === "a" ? "text-success-700" : "text-neutral-500";
  const rotulo = marca === "pd" ? "Preço da perda" : marca === "fr" ? "Preço fraco" : marca === "aa" ? "Preço AA" : marca === "a" ? "Preço A" : "Preço bom";

  return (
    <label
      className={`inline-flex h-8 shrink-0 flex-nowrap items-center gap-0.5 rounded-md px-1 focus-within:bg-brand-50/70 focus-within:ring-2 focus-within:ring-brand-300 ${tom}`}
    >
      <span className={`shrink-0 text-[11px] font-semibold ${tomMarca}`}>R$</span>
      <input
        data-nav-preco=""
        inputMode="decimal"
        aria-label={rotulo}
        className="h-full w-[3.25rem] shrink-0 bg-transparent px-0.5 text-sm tabular-nums outline-none placeholder:text-neutral-300"
        value={texto}
        onChange={(e) => {
          const valor = e.target.value;
          setTexto(valor);
          if (valor.trim() === "") {
            onChange(null);
            return;
          }
          const parsed = parsePreco(valor);
          if (parsed != null) onChange(parsed);
        }}
        onKeyDown={aoTeclarPreco}
        onFocus={() => setFocado(true)}
        onBlur={() => {
          setFocado(false);
          setTexto(formatPreco(value));
        }}
        placeholder="0,00"
      />
      {marca ? <span className={`shrink-0 text-[10px] font-extrabold uppercase leading-none ${tomMarca}`}>{marca}</span> : null}
    </label>
  );
}

function PreviewSobra({
  relatorio,
  nome,
}: {
  relatorio: ReturnType<typeof montarRelatorioSobra>;
  nome: string;
}) {
  if (relatorio.dias.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-10 text-center text-sm text-neutral-400">
        {nome ? `Nada sobrando de ${nome} nesse dia.` : "Nada sobrando nesse dia."}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <Card label="Lotes" value={relatorio.lotes} />
        <Card label="Sobra" value={`${relatorio.total} cx`} cor="danger" />
      </div>

      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        <h3 className="border-b border-neutral-100 px-4 py-3 text-xs font-bold uppercase tracking-widest text-neutral-500">
          Por mercadoria
        </h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-neutral-50">
              <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Mercadoria</th>
              <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase text-danger-500">Sobra</th>
            </tr>
          </thead>
          <tbody>
            {relatorio.porMercadoria.map((item) => (
              <tr key={item.mercadoria} className="border-t border-neutral-100">
                <td className="px-4 py-2.5 font-medium text-neutral-800">{item.mercadoria}</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-bold text-danger-600">{item.qtd} cx</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {relatorio.dias.map((dia) => (
        <section key={dia.data} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          <div className="flex items-center justify-between border-b border-neutral-100 bg-neutral-50 px-4 py-3">
            <h3 className="text-sm font-bold text-neutral-800">{formatDate(dia.data)}</h3>
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{dia.total} cx</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Fornecedor</th>
                <th className="px-4 py-2.5 text-left text-xs font-semibold uppercase text-neutral-500">Mercadoria</th>
                <th className="px-4 py-2.5 text-right text-xs font-semibold uppercase text-danger-500">Sobra</th>
              </tr>
            </thead>
            <tbody>
              {dia.itens.map((item, i) => (
                <tr key={`${item.produtor}-${item.mercadoria}-${i}`} className="border-t border-neutral-100">
                  <td className="px-4 py-2.5 font-semibold text-neutral-800">{item.produtor}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{item.mercadoria}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-bold text-danger-600">
                    {item.qtd} cx
                    {item.fraca > 0 ? (
                      <sup className="ml-0.5 text-[9px] font-extrabold">
                        {item.fraca >= item.qtd ? "fr" : `${item.fraca} fr`}
                      </sup>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

function MarcacaoFeito({ partes }: { partes: ParteFeitoFolha[] }) {
  if (partes.length === 0) return <span className="font-normal text-neutral-400">—</span>;
  return (
    <>
      {partes.map((parte, i) => (
        <span
          key={`${parte.sup ?? (parte.perda ? "perda" : "boa")}-${i}`}
          className={parte.perda ? "text-danger-500" : parte.sup === "fr" ? "text-warning-600" : undefined}
        >
          {i > 0 ? " + " : ""}
          {parte.n}
          {parte.sup ? <sup className="text-[10px] font-extrabold">{parte.sup}</sup> : null}
          {parte.perda ? " perda" : null}
        </span>
      ))}
    </>
  );
}

function argsDaFeita(linha: LinhaFornecedor) {
  return {
    mercadoria: linha.mercadoria,
    destinos: linha.destinosFeito,
    qtd: linha.veio,
    feitaBoa: linha.feitaBoa,
    feitaAa: linha.feitaAa,
    feitaA: linha.feitaA,
    feitaFraca: linha.feitaFraca,
    feitaPerda: linha.feitaPerda,
    rendimentoExtra: linha.rendimentoExtra,
  };
}

function FeitoEditavel({
  linha,
  editando,
  podeEditar,
  onEditar,
  onPronto,
  onGravar,
}: {
  linha: LinhaFornecedor;
  editando: boolean;
  podeEditar: boolean;
  onEditar: () => void;
  onPronto: () => void;
  onGravar: (patch: {
    feitaBoa?: number | null;
    feitaFraca?: number | null;
    feitaAa?: number | null;
    feitaA?: number | null;
    feitaPerda?: number | null;
    rendimentoExtra?: number;
  }) => void;
}) {
  const salvarAgora = useRef<(() => void) | null>(null);
  if (editando) {
    const args = argsDaFeita(linha);
    const resumo = resumoQtdFeita(args);
    const status = statusQtdFeita(linha.veio, resumo);
    const sobra = calcularSobra(linha.veio, resumo);
    return (
      <div className="leading-tight">
        <div className="flex items-center gap-0.5">
          {ehTomate(linha.mercadoria) ? (
            <CampoQtdFeitaTomate
              classes={classesFeitaTomate(args)}
              salvarAgora={salvarAgora}
              onChange={(campo, valor) => onGravar({ [campo]: valor })}
            />
          ) : (
            <CampoQtdFeita
              boa={linha.feitaBoa ?? resumo.boa}
              fraca={linha.feitaFraca ?? resumo.fraca}
              perda={linha.feitaPerda ?? resumo.perda}
              salvarAgora={salvarAgora}
              onChange={(boa, fraca) => {
                const extra = extraDeFeita(linha.veio, linha.destinosFeito, boa, fraca);
                onGravar({
                  feitaBoa: boa,
                  feitaFraca: fraca,
                  rendimentoExtra: extra || undefined,
                });
              }}
              onPerda={(feitaPerda) => onGravar({ feitaPerda })}
            />
          )}
          <button
            type="button"
            onMouseDown={(evento) => {
              evento.preventDefault();
              salvarAgora.current?.();
            }}
            onClick={onPronto}
            className="rounded-md p-1 text-success-600 hover:bg-success-50"
            title="Pronto"
          >
            <Check size={14} />
          </button>
        </div>
        {status === "parcial" && (
          <p className="mt-0.5 whitespace-nowrap text-xs font-medium text-danger-500">falta fazer {sobra}</p>
        )}
        {(status === "completo" || status === "excedente") && (
          <p className="mt-0.5 whitespace-nowrap text-xs font-medium text-success-600">completo</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-1">
      <FeitoFolha linha={linha} />
      {podeEditar && (
        <button
          type="button"
          onClick={onEditar}
          className="rounded-md p-1 text-neutral-400 hover:bg-brand-50 hover:text-brand-600"
          title="Editar quantidade feita"
          aria-label="Editar quantidade feita"
        >
          <Pencil size={12} />
        </button>
      )}
    </div>
  );
}

function numeroParaTexto(valor: number | null): string {
  return valor == null ? "" : String(valor);
}

function textoParaQtd(texto: string): number | null {
  const limpo = texto.trim();
  if (limpo === "") return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) ? Math.max(0, numero) : null;
}

function soQtdDigitada(valor: string): string {
  return valor.replace(/[^\d]/g, "");
}

function CampoQtdFeita({
  boa,
  fraca,
  perda,
  salvarAgora,
  onChange,
  onPerda,
}: {
  boa: number | null;
  fraca: number | null;
  perda: number | null;
  salvarAgora: { current: (() => void) | null };
  onChange: (boa: number | null, fraca: number | null) => void;
  onPerda: (perda: number | null) => void;
}) {
  const [textoBoa, setTextoBoa] = useState(() => numeroParaTexto(boa));
  const [textoFraca, setTextoFraca] = useState(() => numeroParaTexto(fraca));
  const [textoPerda, setTextoPerda] = useState(() => numeroParaTexto(perda));
  const [foco, setFoco] = useState<"boa" | "fraca" | "perda" | null>(null);
  const focoRef = useRef(foco);
  const textoBoaRef = useRef(textoBoa);
  const textoFracaRef = useRef(textoFraca);
  const textoPerdaRef = useRef(textoPerda);
  const digitouBoa = useRef(false);
  const digitouFraca = useRef(false);
  const digitouPerda = useRef(false);
  focoRef.current = foco;

  useEffect(() => {
    if (focoRef.current === "boa") return;
    const texto = numeroParaTexto(boa);
    if (digitouBoa.current) {
      if (texto === textoBoaRef.current) digitouBoa.current = false;
      return;
    }
    textoBoaRef.current = texto;
    setTextoBoa(texto);
  }, [boa]);

  useEffect(() => {
    if (focoRef.current === "fraca") return;
    const texto = numeroParaTexto(fraca);
    if (digitouFraca.current) {
      if (texto === textoFracaRef.current) digitouFraca.current = false;
      return;
    }
    textoFracaRef.current = texto;
    setTextoFraca(texto);
  }, [fraca]);

  useEffect(() => {
    if (focoRef.current === "perda") return;
    const texto = numeroParaTexto(perda);
    if (digitouPerda.current) {
      if (texto === textoPerdaRef.current) digitouPerda.current = false;
      return;
    }
    textoPerdaRef.current = texto;
    setTextoPerda(texto);
  }, [perda]);

  function gravar(proximaBoa: string, proximaFraca: string) {
    const nBoa = textoParaQtd(proximaBoa);
    const nFraca = textoParaQtd(proximaFraca);
    if ((proximaBoa.trim() !== "" && nBoa == null) || (proximaFraca.trim() !== "" && nFraca == null)) return;
    onChange(nBoa, nFraca);
  }

  salvarAgora.current = () => {
    gravar(textoBoaRef.current, textoFracaRef.current);
    onPerda(textoParaQtd(textoPerdaRef.current));
  };

  const campo =
    "h-8 w-11 shrink-0 rounded-md bg-transparent px-1 text-center text-sm tabular-nums text-neutral-800 outline-none focus:bg-brand-50/70 focus:ring-2 focus:ring-brand-300";
  return (
    <div className="flex flex-nowrap items-center gap-0.5 whitespace-nowrap">
      <input
        inputMode="numeric"
        className={campo}
        value={textoBoa}
        placeholder="0"
        title="Feito bom"
        aria-label="Quantidade boa"
        onFocus={() => setFoco("boa")}
        onChange={(e) => {
          const valor = soQtdDigitada(e.target.value);
          digitouBoa.current = true;
          textoBoaRef.current = valor;
          setTextoBoa(valor);
        }}
        onBlur={() => {
          setFoco(null);
          gravar(textoBoaRef.current, textoFracaRef.current);
        }}
      />
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoFraca}
          placeholder="0"
          title="Feito fraco"
          aria-label="Quantidade fraca"
          onFocus={() => setFoco("fraca")}
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            digitouFraca.current = true;
            textoFracaRef.current = valor;
            setTextoFraca(valor);
          }}
          onBlur={() => {
            setFoco(null);
            gravar(textoBoaRef.current, textoFracaRef.current);
          }}
        />
        <span className="shrink-0 text-[10px] font-extrabold uppercase text-warning-600">fr</span>
      </label>
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoPerda}
          placeholder="0"
          title="Perda"
          aria-label="Quantidade perda"
          onFocus={() => setFoco("perda")}
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            digitouPerda.current = true;
            textoPerdaRef.current = valor;
            setTextoPerda(valor);
          }}
          onBlur={() => {
            setFoco(null);
            onPerda(textoParaQtd(textoPerdaRef.current));
          }}
        />
        <span className="shrink-0 text-[10px] font-extrabold uppercase text-danger-600">pd</span>
      </label>
    </div>
  );
}

function CampoQtdFeitaTomate({
  classes,
  salvarAgora,
  onChange,
}: {
  classes: { bom: number; aa: number; a: number; fr: number; perda: number };
  salvarAgora: { current: (() => void) | null };
  onChange: (campo: "feitaBoa" | "feitaAa" | "feitaA" | "feitaFraca" | "feitaPerda", valor: number | null) => void;
}) {
  const [textoBom, setTextoBom] = useState(numeroParaTexto(classes.bom));
  const [textoAa, setTextoAa] = useState(numeroParaTexto(classes.aa));
  const [textoA, setTextoA] = useState(numeroParaTexto(classes.a));
  const [textoFr, setTextoFr] = useState(numeroParaTexto(classes.fr));
  const [textoPerda, setTextoPerda] = useState(numeroParaTexto(classes.perda));
  const textoBomRef = useRef(textoBom);
  const textoAaRef = useRef(textoAa);
  const textoARef = useRef(textoA);
  const textoFrRef = useRef(textoFr);
  const textoPerdaRef = useRef(textoPerda);
  const campo =
    "h-8 w-11 rounded-md bg-transparent text-center text-sm font-semibold tabular-nums text-neutral-800 outline-none focus:bg-brand-50/70 focus:ring-2 focus:ring-brand-300";
  const gravar = (campoNome: "feitaBoa" | "feitaAa" | "feitaA" | "feitaFraca" | "feitaPerda", texto: string) => {
    onChange(campoNome, textoParaQtd(texto));
  };
  salvarAgora.current = () => {
    gravar("feitaBoa", textoBomRef.current);
    gravar("feitaAa", textoAaRef.current);
    gravar("feitaA", textoARef.current);
    gravar("feitaFraca", textoFrRef.current);
    gravar("feitaPerda", textoPerdaRef.current);
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      <input
        inputMode="numeric"
        className={campo}
        value={textoBom}
        placeholder="0"
        title="Feito bom"
        aria-label="Quantidade boa"
        onChange={(e) => {
          const valor = soQtdDigitada(e.target.value);
          textoBomRef.current = valor;
          setTextoBom(valor);
        }}
        onBlur={() => gravar("feitaBoa", textoBomRef.current)}
      />
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoAa}
          placeholder="0"
          title="Feito AA"
          aria-label="Quantidade AA"
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            textoAaRef.current = valor;
            setTextoAa(valor);
          }}
          onBlur={() => gravar("feitaAa", textoAaRef.current)}
        />
        <span className="text-[10px] font-extrabold text-brand-700">aa</span>
      </label>
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoA}
          placeholder="0"
          title="Feito A"
          aria-label="Quantidade A"
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            textoARef.current = valor;
            setTextoA(valor);
          }}
          onBlur={() => gravar("feitaA", textoARef.current)}
        />
        <span className="text-[10px] font-extrabold text-success-700">a</span>
      </label>
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoFr}
          placeholder="0"
          title="Feito fraco"
          aria-label="Quantidade fraca"
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            textoFrRef.current = valor;
            setTextoFr(valor);
          }}
          onBlur={() => gravar("feitaFraca", textoFrRef.current)}
        />
        <span className="text-[10px] font-extrabold uppercase text-warning-600">fr</span>
      </label>
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoPerda}
          placeholder="0"
          title="Perda"
          aria-label="Quantidade perda"
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            textoPerdaRef.current = valor;
            setTextoPerda(valor);
          }}
          onBlur={() => gravar("feitaPerda", textoPerdaRef.current)}
        />
        <span className="text-[10px] font-extrabold uppercase text-danger-600">pd</span>
      </label>
    </div>
  );
}

function FeitoFolha({ linha }: { linha: LinhaFornecedor }) {
  const args = {
    mercadoria: linha.mercadoria,
    destinos: linha.destinosFeito,
    qtd: linha.veio,
    feitaBoa: linha.feitaBoa,
    feitaAa: linha.feitaAa,
    feitaA: linha.feitaA,
    feitaFraca: linha.feitaFraca,
    feitaPerda: linha.feitaPerda,
    rendimentoExtra: linha.rendimentoExtra,
  };
  const partes = partesFeitoFolha(args);
  const resumo = resumoQtdFeita(args);
  const status = statusQtdFeita(linha.veio, resumo);
  const sobra = calcularSobra(linha.veio, resumo);
  if (partes.length === 0) return <span className="text-neutral-400">—</span>;
  return (
    <div className="leading-tight">
      <p className="whitespace-nowrap font-semibold text-neutral-800">
        <MarcacaoFeito partes={partes} />
      </p>
      {status === "parcial" && (
        <p className="mt-0.5 whitespace-nowrap text-xs font-medium text-danger-500">falta fazer {sobra}</p>
      )}
      {(status === "completo" || status === "excedente") && (
        <p className="mt-0.5 whitespace-nowrap text-xs font-medium text-success-600">completo</p>
      )}
    </div>
  );
}

function Card({
  label,
  value,
  cor,
}: {
  label: string;
  value: number | string;
  cor?: "success" | "warning" | "danger";
}) {
  const cores = {
    success: "text-success-600",
    warning: "text-warning-600",
    danger: "text-danger-500",
  };
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-3">
      <p className={`text-2xl font-bold tabular-nums ${cor ? cores[cor] : "text-neutral-800"}`}>{value}</p>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">{label}</p>
    </div>
  );
}
