import { HardDriveDownload, Printer } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { baixarBackup } from "../../api/http";
import { AutorizarModal } from "../auth/AutorizarModal";
import { CampoTravado } from "../auth/CampoTravado";
import { useAuth } from "../../context/AuthContext";
import { useData } from "../../context/DataContext";
import { usePlanilha } from "../../context/PlanilhaContext";
import { useToast } from "../../context/ToastContext";
import type { AjusteRelatorio } from "../../types";
import type { CampoTrava } from "../../utils/permissoes";
import { campoTravado, ehResponsavel } from "../../utils/permissoes";
import { ehTomate } from "../../utils/classificacao";
import {
  calcularSobra,
  classesFeitaTomate,
  destinosVisiveis,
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
const CHAVE_FILTROS_RELATORIO = "relatorio-filtros-v1";

function dataIso(valor: unknown, padrao: string): string {
  return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : padrao;
}

function lerFiltrosRelatorio(dia: string): {
  tipo: TipoRelatorio;
  de: string;
  ate: string;
  fornecedorSel: string;
} {
  const padrao = { tipo: "operacao" as TipoRelatorio, de: dia, ate: dia, fornecedorSel: "" };
  try {
    const bruto = sessionStorage.getItem(CHAVE_FILTROS_RELATORIO);
    if (!bruto) return padrao;
    const lido = JSON.parse(bruto) as unknown;
    if (!lido || typeof lido !== "object" || Array.isArray(lido)) return padrao;
    const dados = lido as Record<string, unknown>;
    const tipo =
      dados.tipo === "fornecedor" || dados.tipo === "sobra" || dados.tipo === "operacao" ? dados.tipo : "operacao";
    return {
      tipo,
      de: dataIso(dados.de, dia),
      ate: dataIso(dados.ate, dia),
      fornecedorSel: typeof dados.fornecedorSel === "string" ? dados.fornecedorSel : "",
    };
  } catch {
    return padrao;
  }
}

function soPrecosImpressao(ajuste: AjusteImpressao | undefined): AjusteImpressao {
  if (!ajuste) return {};
  const precos: AjusteImpressao = {};
  if (ajuste.preco !== undefined) precos.preco = ajuste.preco;
  if (ajuste.precoFraco !== undefined) precos.precoFraco = ajuste.precoFraco;
  if (ajuste.precoAa !== undefined) precos.precoAa = ajuste.precoAa;
  if (ajuste.precoA !== undefined) precos.precoA = ajuste.precoA;
  if (ajuste.precoPerda !== undefined) precos.precoPerda = ajuste.precoPerda;
  return precos;
}

function lerAjustesImpressao(): Record<string, AjusteImpressao> {
  try {
    const bruto = sessionStorage.getItem(CHAVE_AJUSTE_IMPRESSAO);
    if (!bruto) return {};
    const lido = JSON.parse(bruto) as unknown;
    if (!lido || typeof lido !== "object" || Array.isArray(lido)) return {};
    const limpo: Record<string, AjusteImpressao> = {};
    for (const [id, ajuste] of Object.entries(lido as Record<string, AjusteImpressao>)) {
      limpo[id] = soPrecosImpressao(ajuste);
    }
    return limpo;
  } catch {
    return {};
  }
}

function combinarAjustesRelatorio(
  precos: Record<string, AjusteImpressao>,
  feitas: Record<string, AjusteRelatorio>,
): Record<string, AjusteImpressao> {
  const ids = new Set([...Object.keys(precos), ...Object.keys(feitas)]);
  const combinados: Record<string, AjusteImpressao> = {};
  for (const id of ids) {
    const feita = feitas[id];
    combinados[id] = {
      ...soPrecosImpressao(precos[id]),
      ...(feita
        ? {
            feitaBoa: feita.feitaBoa,
            feitaAa: feita.feitaAa,
            feitaA: feita.feitaA,
            feitaFraca: feita.feitaFraca,
            feitaPerda: feita.feitaPerda,
          }
        : {}),
    };
  }
  return combinados;
}

function argsFeita(linha: LinhaFornecedor) {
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

function feitaExibida(linha: LinhaFornecedor): Omit<AjusteRelatorio, "entradaId"> {
  if (ehTomate(linha.mercadoria)) {
    const classes = classesFeitaTomate({
      destinos: linha.destinosFeito,
      qtd: linha.veio,
      feitaBoa: linha.feitaBoa,
      feitaAa: linha.feitaAa,
      feitaA: linha.feitaA,
      feitaFraca: linha.feitaFraca,
      feitaPerda: linha.feitaPerda,
      rendimentoExtra: linha.rendimentoExtra,
    });
    return {
      feitaBoa: classes.bom,
      feitaAa: classes.aa,
      feitaA: classes.a,
      feitaFraca: classes.fr,
      feitaPerda: classes.perda,
    };
  }
  const resumo = resumoQtdFeita(argsFeita(linha));
  return {
    feitaBoa: resumo.boa,
    feitaAa: null,
    feitaA: null,
    feitaFraca: resumo.fraca,
    feitaPerda: resumo.perda,
  };
}

function mesmaFeita(
  a: Omit<AjusteRelatorio, "entradaId">,
  b: Omit<AjusteRelatorio, "entradaId">,
) {
  return (
    (a.feitaBoa ?? null) === (b.feitaBoa ?? null) &&
    (a.feitaAa ?? null) === (b.feitaAa ?? null) &&
    (a.feitaA ?? null) === (b.feitaA ?? null) &&
    (a.feitaFraca ?? null) === (b.feitaFraca ?? null) &&
    (a.feitaPerda ?? null) === (b.feitaPerda ?? null)
  );
}

function mapaLinhas(relatorio: RelatorioFornecedor): Record<string, LinhaFornecedor> {
  const mapa: Record<string, LinhaFornecedor> = {};
  for (const grupo of relatorio.grupos) {
    for (const linha of grupo.linhas) {
      if (!mapa[linha.id] || !linha.vendaDaSobra) mapa[linha.id] = linha;
    }
  }
  return mapa;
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
      if (linha.vendaDaSobra) return { ...linha, ...soPrecosImpressao(ajuste) };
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
  const { entradas, usandoBanco, atualizarAgora, ajustesRelatorio } = usePlanilha();
  const { fornecedores, produtos, clientes } = useData();
  const { showSuccess, showError } = useToast();
  const [baixando, setBaixando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [filtrosIniciais] = useState(() => lerFiltrosRelatorio(dia));
  const [tipo, setTipo] = useState<TipoRelatorio>(filtrosIniciais.tipo);
  const [de, setDe] = useState(filtrosIniciais.de);
  const [ate, setAte] = useState(filtrosIniciais.ate);
  const [fornecedorSel, setFornecedorSel] = useState(filtrosIniciais.fornecedorSel);
  const [ajustesImpressao, setAjustesImpressao] = useState<Record<string, AjusteImpressao>>(lerAjustesImpressao);

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAVE_FILTROS_RELATORIO, JSON.stringify({ tipo, de, ate, fornecedorSel }));
    } catch {
      /* o filtro continua só nesta tela */
    }
  }, [tipo, de, ate, fornecedorSel]);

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
  const fornecedorBase = useMemo(
    () => montarRelatorioFornecedor(entradasFiltradas, inicio, fim),
    [entradasFiltradas, inicio, fim],
  );
  const ajustesCombinados = useMemo(
    () => combinarAjustesRelatorio(ajustesImpressao, ajustesRelatorio),
    [ajustesImpressao, ajustesRelatorio],
  );
  const fornecedor = useMemo(
    () => aplicarAjustesImpressao(fornecedorBase, ajustesCombinados),
    [fornecedorBase, ajustesCombinados],
  );
  const linhasFolha = useMemo(() => mapaLinhas(fornecedorBase), [fornecedorBase]);

  function ajustarImpressao(id: string, patch: AjusteImpressao) {
    setAjustesImpressao((prev) => {
      const proximo = { ...prev, [id]: soPrecosImpressao({ ...prev[id], ...patch }) };
      sessionStorage.setItem(CHAVE_AJUSTE_IMPRESSAO, JSON.stringify(proximo));
      return proximo;
    });
  }
  const sobra = useMemo(
    () => montarRelatorioSobra(entradasFiltradas, ate, fornecedorSel || undefined),
    [entradasFiltradas, ate, fornecedorSel],
  );

  function focarCampo(seletor: string) {
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>(seletor)?.focus();
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          {tipo !== "sobra" && (
            <DatePicker
              label="De"
              value={de}
              onChange={setDe}
              campoNav="de"
              onEnter={() => focarCampo("input[data-nav-data='ate']")}
            />
          )}
          <DatePicker
            label={tipo === "sobra" ? "Posição em" : "Até"}
            value={ate}
            onChange={setAte}
            campoNav="ate"
            onEnter={() => focarCampo("[data-relatorio-fornecedor] input")}
          />

          <div className="w-[16rem]" data-relatorio-fornecedor="">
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
            icon={<Printer size={16} />}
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
                      aplicarAjustesImpressao(
                        montarRelatorioFornecedor(lista, inicio, fim),
                        combinarAjustesRelatorio(ajustesImpressao, fresco.ajustesRelatorio ?? ajustesRelatorio),
                      ),
                    );
                  }
                  else imprimirRelatorioSobra(montarRelatorioSobra(lista, ate, fornecedorSel || undefined));
                } finally {
                  setGerando(false);
                }
              })();
            }}
          >
            {gerando ? "Preparando…" : "Imprimir"}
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
            ? "Digite a data e aperte Enter para ir ao fornecedor. A sobra é o que ainda está no estoque nesse dia, igual na aba Sobras. Digite o fornecedor se quiser só o dele."
            : tipo === "fornecedor"
              ? "Digite a data e aperte Enter para ir ao próximo campo. Na coluna Feito, clique em Editar ao lado da quantidade para ajustar só deste relatório. A folha do dia continua com o que entrou e o que saiu. Na tela aparece que foi alterado; na impressão sai só o número novo."
              : "Digite a data e aperte Enter para ir ao próximo campo. Use as setas duplas do calendário para voltar um ano. Digite o fornecedor para filtrar. O backup guarda a folha inteira para reabrir depois."}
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
        <PreviewFornecedor
          relatorio={fornecedor}
          linhasFolha={linhasFolha}
          nome={fornecedorSel}
          onAjustar={ajustarImpressao}
        />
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
  linhasFolha,
  nome,
  onAjustar,
}: {
  relatorio: ReturnType<typeof montarRelatorioFornecedor>;
  linhasFolha: Record<string, LinhaFornecedor>;
  nome: string;
  onAjustar: (id: string, patch: AjusteImpressao) => void;
}) {
  const { updateEntrada, entradaGravada, salvarAjusteRelatorio, limparAjusteRelatorio } = usePlanilha();
  const { usuario, travas, modoLivre, estaLiberado } = useAuth();
  const podeMarcarPago = ehResponsavel(usuario) || modoLivre;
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
                  const destinosChip = destinosVisiveis(linha.destinos, linha.feitaPerda);
                  return (
                  <Fragment key={linha.id}>
                  {i > 0 && (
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
                      <FeitoRelatorio
                        linha={linha}
                        original={linhasFolha[linha.id]}
                        onSalvar={(patch) => salvarAjusteRelatorio(linha.id, patch)}
                        onLimpar={() => limparAjusteRelatorio(linha.id)}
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
                          onPreco={(preco) => {
                            onAjustar(linha.id, { preco });
                            updateEntrada(linha.id, { preco });
                          }}
                          onPrecoAa={(precoAa) => {
                            onAjustar(linha.id, { precoAa });
                            updateEntrada(linha.id, { precoAa });
                          }}
                          onPrecoA={(precoA) => {
                            onAjustar(linha.id, { precoA });
                            updateEntrada(linha.id, { precoA });
                          }}
                          onPrecoFraco={(precoFraco) => {
                            onAjustar(linha.id, { precoFraco });
                            updateEntrada(linha.id, { precoFraco });
                          }}
                          onPrecoPerda={(precoPerda) => {
                            onAjustar(linha.id, { precoPerda });
                            updateEntrada(linha.id, { precoPerda });
                          }}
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
          if (texto.trim() === "") {
            if (value != null) onChange(null);
            setTexto("");
            return;
          }
          const parsed = parsePreco(texto);
          if (parsed != null) {
            if (parsed !== (value ?? null)) onChange(parsed);
            setTexto(formatPreco(parsed));
            return;
          }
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

function textoQtd(valor: number | null | undefined) {
  if (valor == null || !Number.isFinite(valor)) return "";
  return valor.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

function FeitoRelatorio({
  linha,
  original,
  onSalvar,
  onLimpar,
}: {
  linha: LinhaFornecedor;
  original?: LinhaFornecedor;
  onSalvar: (patch: Omit<AjusteRelatorio, "entradaId">) => Promise<void>;
  onLimpar: () => Promise<void>;
}) {
  const folha = original ?? linha;
  const exibida = feitaExibida(linha);
  const daFolha = feitaExibida(folha);
  const alterado = !linha.vendaDaSobra && !mesmaFeita(exibida, daFolha);
  const tomate = ehTomate(linha.mercadoria);
  const [rascunho, setRascunho] = useState({
    feitaBoa: textoQtd(exibida.feitaBoa),
    feitaAa: textoQtd(exibida.feitaAa),
    feitaA: textoQtd(exibida.feitaA),
    feitaFraca: textoQtd(exibida.feitaFraca),
    feitaPerda: textoQtd(exibida.feitaPerda),
  });
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState(false);

  useEffect(() => {
    setRascunho({
      feitaBoa: textoQtd(exibida.feitaBoa),
      feitaAa: textoQtd(exibida.feitaAa),
      feitaA: textoQtd(exibida.feitaA),
      feitaFraca: textoQtd(exibida.feitaFraca),
      feitaPerda: textoQtd(exibida.feitaPerda),
    });
  }, [exibida.feitaBoa, exibida.feitaAa, exibida.feitaA, exibida.feitaFraca, exibida.feitaPerda]);

  async function gravar() {
    if (linha.vendaDaSobra || salvando) return;
    const lido = (texto: string, atual: number | null | undefined) => {
      if (!texto.trim()) return atual ?? 0;
      const n = parsePreco(texto);
      return n == null ? (atual ?? 0) : Math.max(0, n);
    };
    const patch = tomate
      ? {
          feitaBoa: lido(rascunho.feitaBoa, exibida.feitaBoa),
          feitaAa: lido(rascunho.feitaAa, exibida.feitaAa),
          feitaA: lido(rascunho.feitaA, exibida.feitaA),
          feitaFraca: lido(rascunho.feitaFraca, exibida.feitaFraca),
          feitaPerda: lido(rascunho.feitaPerda, exibida.feitaPerda),
        }
      : {
          feitaBoa: lido(rascunho.feitaBoa, exibida.feitaBoa),
          feitaAa: null,
          feitaA: null,
          feitaFraca: lido(rascunho.feitaFraca, exibida.feitaFraca),
          feitaPerda: lido(rascunho.feitaPerda, exibida.feitaPerda),
        };
    if (mesmaFeita(patch, daFolha)) {
      if (!alterado) return;
      setSalvando(true);
      try {
        await onLimpar();
      } finally {
        setSalvando(false);
      }
      return;
    }
    if (mesmaFeita(patch, exibida)) return;
    setSalvando(true);
    try {
      await onSalvar(patch);
    } finally {
      setSalvando(false);
    }
  }

  if (linha.vendaDaSobra) return <FeitoFolha linha={linha} />;

  const campos = tomate
    ? ([
        ["feitaBoa", "bom"],
        ["feitaAa", "aa"],
        ["feitaA", "a"],
        ["feitaFraca", "fr"],
        ["feitaPerda", "perda"],
      ] as const)
    : ([
        ["feitaBoa", "boa"],
        ["feitaFraca", "fr"],
        ["feitaPerda", "perda"],
      ] as const);

  return (
    <div className="leading-tight">
      <div className="flex flex-wrap items-start gap-2">
        <FeitoFolha linha={linha} />
        <button
          type="button"
          disabled={salvando}
          onClick={() => setEditando((aberto) => !aberto)}
          className="mt-0.5 shrink-0 rounded-md border border-neutral-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-100"
        >
          {editando ? "Fechar" : "Editar"}
        </button>
      </div>
      {editando ? (
        <div className="mt-1.5 flex flex-wrap items-end gap-1.5">
          {campos.map(([campo, marca], indice) => (
            <label key={campo} className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">{marca}</span>
              <input
                autoFocus={indice === 0}
                value={rascunho[campo]}
                disabled={salvando}
                inputMode="decimal"
                onChange={(evento) => setRascunho((prev) => ({ ...prev, [campo]: evento.target.value }))}
                onBlur={() => {
                  void gravar();
                }}
                onKeyDown={(evento) => {
                  if (evento.key === "Enter") {
                    evento.preventDefault();
                    (evento.target as HTMLInputElement).blur();
                  }
                  if (evento.key === "Escape") {
                    evento.preventDefault();
                    setEditando(false);
                  }
                }}
                className="w-14 rounded-md border border-neutral-200 bg-white px-1.5 py-1 text-xs tabular-nums text-neutral-800 outline-none focus:border-brand-500"
              />
            </label>
          ))}
        </div>
      ) : null}
      {alterado ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="rounded bg-warning-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-warning-700">
            alterado
          </span>
          <span className="text-[11px] text-neutral-500">
            folha: <MarcacaoFeito partes={partesFeitoFolha(argsFeita(folha))} />
          </span>
          <button
            type="button"
            disabled={salvando}
            onClick={() => {
              void onLimpar();
            }}
            className="text-[11px] font-medium text-brand-700 hover:underline"
          >
            usar da folha
          </button>
        </div>
      ) : null}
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
