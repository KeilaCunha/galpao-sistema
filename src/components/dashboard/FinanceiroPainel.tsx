import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ErroApi } from "../../api/http";
import { usePlanilha } from "../../context/PlanilhaContext";
import { produtosDoDia, valorCaixaNaData, type ValorCaixa } from "../../modules/fiscal/saidas";
import { SaidaClientes } from "./SaidaClientes";
import { useToast } from "../../context/ToastContext";
import {
  apagarEntrada,
  carregarPainel,
  consultarStatusSefaz,
  lancarEntrada,
  listarPagamentos,
  salvarEmitente,
  salvarPrecoCaixa,
} from "../../modules/fiscal/api";
import type { EmitenteFiscal, NotaFiscalResumo, PainelFiscal, StatusSefaz } from "../../modules/fiscal/tipos";
import { formatCurrency, formatDate, formatPreco, parsePreco } from "../../utils/format";
import { Button } from "../ui/Button";

type Lado = "entrada" | "saida" | "pagamentos" | "valores";

function textoErro(erro: unknown) {
  return erro instanceof ErroApi ? erro.message : "Não deu para concluir agora.";
}

const EMITENTE_EXEMPLO: EmitenteFiscal = {
  cnpj: "45121933000175",
  ie: "12363702",
  razaoSocial: "EMPORIO DO CAMPO JR LTDA",
  nomeFantasia: "EMPORIO DO CAMPO JR",
  regime: "3",
  serie: 1,
  ultimoNumero: 0,
  logradouro: "ROD BR 116",
  numero: "56",
  bairro: "VOLTA DO PIAO",
  municipio: "SAO JOSE DO VALE DO RIO PRETO",
  codigoMunicipio: "3305158",
  uf: "RJ",
  cep: "25780000",
  fone: "",
};

export function FinanceiroPainel({ dia }: { dia: string }) {
  const { usandoBanco, entradas } = usePlanilha();
  const { showSuccess, showError } = useToast();
  const [lado, setLado] = useState<Lado>("saida");
  const [painel, setPainel] = useState<PainelFiscal | null>(null);
  const [status, setStatus] = useState<StatusSefaz | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [emitenteAberto, setEmitenteAberto] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [valorEntrada, setValorEntrada] = useState("");
  const [falhaCarga, setFalhaCarga] = useState("");
  const [pagamentos, setPagamentos] = useState<NotaFiscalResumo[]>([]);

  async function recarregar() {
    if (!usandoBanco) return;
    const dados = await carregarPainel(dia);
    setPainel(dados);
    setEmitenteAberto(!dados.emitente.cnpj);
  }

  useEffect(() => {
    if (!usandoBanco) return;
    let cancelado = false;
    setFalhaCarga("");
    carregarPainel(dia)
      .then((dados) => {
        if (cancelado) return;
        setPainel(dados);
        setEmitenteAberto(!dados.emitente.cnpj);
      })
      .catch((erro) => {
        if (!cancelado) setFalhaCarga(textoErro(erro));
      });
    return () => {
      cancelado = true;
    };
  }, [dia, usandoBanco]);

  async function gravarEmitente(emitente: EmitenteFiscal) {
    try {
      const salvo = await salvarEmitente(emitente);
      setPainel((atual) => (atual ? { ...atual, emitente: salvo } : atual));
      setEmitenteAberto(false);
      showSuccess("Emitente gravado.");
    } catch (erro) {
      showError(textoErro(erro));
    }
  }

  async function gravarPreco(data: string, mercadoria: string, valor: number | null) {
    const salvo = await salvarPrecoCaixa({ data, mercadoria, valor });
    const diaPreco = data.slice(0, 10);
    setPainel((atual) => {
      if (!atual) return atual;
      const chave = mercadoria.trim().toLocaleLowerCase("pt-BR");
      const precos = (atual.precos ?? []).filter(
        (item) => !(item.data.slice(0, 10) === diaPreco && item.mercadoria.trim().toLocaleLowerCase("pt-BR") === chave),
      );
      if (salvo) precos.push(salvo);
      return { ...atual, precos };
    });
  }

  async function abrirPagamentos() {
    setLado("pagamentos");
    if (!usandoBanco) return;
    try {
      setPagamentos(await listarPagamentos());
    } catch (erro) {
      showError(textoErro(erro));
    }
  }

  async function checarSefaz() {
    setConsultando(true);
    try {
      setStatus(await consultarStatusSefaz());
    } catch (erro) {
      showError(textoErro(erro));
    } finally {
      setConsultando(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-success-50 p-1" role="tablist" aria-label="Entrada e saída">
          {(
            [
              ["entrada", "Entrada"],
              ["saida", "Saída"],
            ] as const
          ).map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={lado === id}
              onClick={() => setLado(id)}
              className={`rounded-lg px-5 py-2 text-sm font-bold transition ${
                lado === id ? "bg-success-500 text-white shadow-sm" : "text-success-700 hover:bg-white"
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setLado("valores")}
            className={`rounded-lg px-4 py-2 text-sm font-bold ${
              lado === "valores" ? "bg-success-500 text-white" : "border border-success-500 text-success-700 hover:bg-success-50"
            }`}
          >
            Valor da caixa
          </button>
          <button
            type="button"
            onClick={() => void abrirPagamentos()}
            className={`rounded-lg px-4 py-2 text-sm font-bold ${
              lado === "pagamentos" ? "bg-success-500 text-white" : "border border-success-500 text-success-700 hover:bg-success-50"
            }`}
          >
            Consultar pagamentos
          </button>
        </div>
      </div>

      {falhaCarga && (
        <div className="rounded-2xl border border-danger-500/30 bg-danger-50 px-4 py-3 text-sm text-danger-600">{falhaCarga}</div>
      )}

      {!usandoBanco && (
        <div className="rounded-2xl border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-800">
          O financeiro grava no banco. Espere o selo verde (Banco ao vivo) para lançar entrada e emitir nota.
        </div>
      )}

      {lado === "entrada" && usandoBanco && (
        <Entradas
          itens={painel?.entradas ?? []}
          descricao={descricao}
          valor={valorEntrada}
          onDescricao={setDescricao}
          onValor={setValorEntrada}
          onLancar={async () => {
            try {
              await lancarEntrada({ data: dia, descricao, valor: Number(valorEntrada.replace(",", ".")) });
              setDescricao("");
              setValorEntrada("");
              showSuccess("Entrada lançada.");
              await recarregar();
            } catch (erro) {
              showError(textoErro(erro));
            }
          }}
          onApagar={async (id) => {
            try {
              await apagarEntrada(id);
              await recarregar();
            } catch (erro) {
              showError(textoErro(erro));
            }
          }}
        />
      )}

      {lado === "saida" && (
        <div className="flex flex-col gap-5">
          {painel && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3">
              <div>
                <p className="text-sm font-bold text-neutral-800">SVRS · SEFAZ-{painel.uf}</p>
                <p className="text-xs text-neutral-500">
                  {painel.certificado.configurado
                    ? `Certificado de ${painel.certificado.titular || "A1"} · vence em ${painel.certificado.dias ?? "—"} dia(s)`
                    : painel.certificado.erro || "Certificado A1 ainda não configurado no servidor."}
                </p>
                {status && (
                  <p className={`mt-1 text-xs font-semibold ${status.operando ? "text-success-600" : "text-warning-700"}`}>
                    cStat {status.cstat} · {status.motivo}
                  </p>
                )}
              </div>
              <Button size="sm" variant="outline" icon={<RefreshCw size={14} />} onClick={() => void checarSefaz()} disabled={consultando}>
                {consultando ? "Consultando…" : "Status do serviço"}
              </Button>
            </div>
          )}

          {painel && (
            <EmitenteForm
              emitente={painel.emitente.cnpj ? painel.emitente : { ...EMITENTE_EXEMPLO, serie: painel.emitente.serie || 1 }}
              aberto={emitenteAberto}
              onAbrir={setEmitenteAberto}
              onSalvar={(emitente) => void gravarEmitente(emitente)}
            />
          )}

          <SaidaClientes
            entradas={entradas}
            dia={dia}
            notas={painel?.notas ?? []}
            precos={painel?.precos ?? []}
            destinatarios={painel?.destinatarios ?? []}
            podeEmitir={usandoBanco}
            onEmitida={recarregar}
            onPreco={gravarPreco}
          />
        </div>
      )}

      {lado === "valores" && (
        <ValoresCaixa
          dia={dia}
          entradas={entradas}
          precos={painel?.precos ?? []}
          podeGravar={usandoBanco}
          onSalvar={(mercadoria, valor) => gravarPreco(dia, mercadoria, valor)}
          onErro={showError}
        />
      )}

      {lado === "pagamentos" && <Pagamentos notas={pagamentos} />}
    </div>
  );
}

function ValoresCaixa({
  dia,
  entradas,
  precos,
  podeGravar,
  onSalvar,
  onErro,
}: {
  dia: string;
  entradas: ReturnType<typeof usePlanilha>["entradas"];
  precos: ValorCaixa[];
  podeGravar: boolean;
  onSalvar: (mercadoria: string, valor: number | null) => Promise<void>;
  onErro: (mensagem: string) => void;
}) {
  const produtos = useMemo(() => produtosDoDia(entradas, dia), [entradas, dia]);
  const [digitado, setDigitado] = useState<Record<string, string>>({});
  const salvarRef = useRef(onSalvar);
  const erroRef = useRef(onErro);
  salvarRef.current = onSalvar;
  erroRef.current = onErro;

  useEffect(() => {
    if (!podeGravar) return;
    let cancelado = false;
    const pendentes = produtos.filter((mercadoria) => {
      const atual = valorCaixaNaData(precos, dia, mercadoria);
      if (atual == null) return false;
      return !precos.some(
        (item) => item.data.slice(0, 10) === dia.slice(0, 10)
          && item.mercadoria.trim().toLocaleLowerCase("pt-BR") === mercadoria.trim().toLocaleLowerCase("pt-BR"),
      );
    });
    if (pendentes.length === 0) return;
    void (async () => {
      try {
        for (const mercadoria of pendentes) {
          if (cancelado) return;
          await salvarRef.current(mercadoria, valorCaixaNaData(precos, dia, mercadoria));
        }
      } catch (erro) {
        if (!cancelado) erroRef.current(textoErro(erro));
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [dia, podeGravar, precos, produtos]);

  async function confirmar(mercadoria: string, texto: string) {
    const valor = parsePreco(texto);
    const atual = valorCaixaNaData(precos, dia, mercadoria);
    if (valor === atual) {
      setDigitado((estado) => {
        const proximo = { ...estado };
        delete proximo[mercadoria];
        return proximo;
      });
      return;
    }
    try {
      await onSalvar(mercadoria, valor);
      setDigitado((estado) => {
        const proximo = { ...estado };
        delete proximo[mercadoria];
        return proximo;
      });
    } catch (erro) {
      onErro(textoErro(erro));
    }
  }

  if (produtos.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-12 text-center text-sm text-neutral-500">
        Nenhum produto neste dia.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <p className="text-sm font-bold text-neutral-800">Valor da caixa · {formatDate(dia)}</p>
      <p className="mt-1 text-xs text-neutral-500">O valor fica salvo. Se não mudar, o dia seguinte já abre com ele.</p>
      <ul className="mt-4 flex flex-col gap-2">
        {produtos.map((mercadoria) => {
          const salvo = valorCaixaNaData(precos, dia, mercadoria);
          const texto = digitado[mercadoria] ?? (salvo == null ? "" : formatPreco(salvo));
          return (
            <li key={mercadoria} className="flex flex-wrap items-center gap-3">
              <span className="min-w-[8rem] text-sm font-semibold text-neutral-800">{mercadoria}</span>
              <input
                inputMode="decimal"
                placeholder="Valor da caixa"
                aria-label={`Valor da caixa de ${mercadoria}`}
                disabled={!podeGravar}
                value={texto}
                onChange={(evento) => setDigitado((estado) => ({ ...estado, [mercadoria]: evento.target.value }))}
                onBlur={() => void confirmar(mercadoria, texto)}
                className="h-10 w-36 rounded-lg border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:bg-neutral-50"
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function diaCurto(iso: string) {
  const [, mes, dia] = iso.slice(0, 10).split("-");
  return dia && mes ? `${dia}/${mes}` : iso;
}

function Pagamentos({ notas }: { notas: NotaFiscalResumo[] }) {
  if (notas.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-12 text-center text-sm text-neutral-500">
        Nenhuma nota paga.
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {notas.map((nota) => (
        <div key={nota.id} className="rounded-2xl border border-neutral-200 bg-white px-4 py-3">
          <div>
            <p className="text-sm font-bold text-neutral-800">{nota.clienteNome}</p>
            <p className="text-xs text-neutral-500">
              {(nota.datas?.length ? nota.datas : [nota.data]).map(diaCurto).join(", ")}
              {nota.numero ? ` · NF-e ${nota.numero}` : ""}
              {" · paga"}
            </p>
          </div>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-neutral-700">
            {(nota.itens ?? []).map((item) => (
              <li key={item.mercadoria} className="flex flex-wrap items-center gap-2">
                <span>
                  {item.quantidade} cx {item.mercadoria}
                </span>
                {item.total != null && <span className="font-semibold text-neutral-800">{formatCurrency(item.total)}</span>}
              </li>
            ))}
          </ul>
          {(nota.itens ?? []).filter((item) => item.total != null).length > 1 && (
            <p className="mt-2 text-sm font-bold text-neutral-800">
              Total {formatCurrency((nota.itens ?? []).reduce((soma, item) => soma + (item.total ?? 0), 0))}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function Entradas({
  itens,
  descricao,
  valor,
  onDescricao,
  onValor,
  onLancar,
  onApagar,
}: {
  itens: PainelFiscal["entradas"];
  descricao: string;
  valor: string;
  onDescricao: (valor: string) => void;
  onValor: (valor: string) => void;
  onLancar: () => void;
  onApagar: (id: string) => void;
}) {
  const total = itens.reduce((soma, item) => soma + item.valor, 0);
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <p className="text-[11px] font-bold uppercase tracking-widest text-neutral-400">Dinheiro que entrou</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-[16rem] flex-1 text-xs font-semibold text-neutral-500">
          Descrição
          <input value={descricao} onChange={(e) => onDescricao(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100" />
        </label>
        <label className="w-32 text-xs font-semibold text-neutral-500">
          Valor
          <input value={valor} onChange={(e) => onValor(e.target.value)} inputMode="decimal" className="mt-1 h-10 w-full rounded-lg border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100" />
        </label>
        <Button onClick={onLancar}>Lançar</Button>
      </div>
      <p className="mt-4 text-sm font-bold text-neutral-800">Total do dia {formatCurrency(total)}</p>
      <ul className="mt-2 divide-y divide-neutral-100">
        {itens.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="text-neutral-700">{item.descricao}</span>
            <span className="flex items-center gap-3">
              <strong>{formatCurrency(item.valor)}</strong>
              <button type="button" className="text-xs font-semibold text-neutral-400 hover:text-danger-500" onClick={() => onApagar(item.id)}>
                Apagar
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EmitenteForm({
  emitente,
  aberto,
  onAbrir,
  onSalvar,
}: {
  emitente: EmitenteFiscal;
  aberto: boolean;
  onAbrir: (aberto: boolean) => void;
  onSalvar: (emitente: EmitenteFiscal) => void;
}) {
  const [form, setForm] = useState(emitente);
  useEffect(() => setForm(emitente), [emitente]);
  const set = (chave: keyof EmitenteFiscal, valor: string) => setForm((atual) => ({ ...atual, [chave]: valor }));
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-neutral-800">Emitente</p>
          <p className="text-xs text-neutral-500">{emitente.razaoSocial || "Ainda sem cadastro fiscal"} {emitente.cnpj ? `· ${emitente.cnpj}` : ""}</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => onAbrir(!aberto)}>{aberto ? "Fechar" : "Editar"}</Button>
      </div>
      {aberto && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Campo label="Razão social" value={form.razaoSocial} onChange={(v) => set("razaoSocial", v)} />
          <Campo label="Nome fantasia" value={form.nomeFantasia} onChange={(v) => set("nomeFantasia", v)} />
          <Campo label="CNPJ" value={form.cnpj} onChange={(v) => set("cnpj", v)} />
          <Campo label="Inscrição estadual" value={form.ie} onChange={(v) => set("ie", v)} />
          <label className="text-xs font-semibold text-neutral-500">
            Regime
            <select value={form.regime} onChange={(e) => set("regime", e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-neutral-200 px-2 text-sm">
              <option value="1">Simples Nacional</option>
              <option value="2">Simples, excesso</option>
              <option value="3">Regime normal</option>
              <option value="4">MEI</option>
            </select>
          </label>
          <Campo label="Série" value={String(form.serie)} onChange={(v) => set("serie", v)} />
          <Campo label="Logradouro" value={form.logradouro} onChange={(v) => set("logradouro", v)} />
          <Campo label="Número" value={form.numero} onChange={(v) => set("numero", v)} />
          <Campo label="Bairro" value={form.bairro} onChange={(v) => set("bairro", v)} />
          <Campo label="Município" value={form.municipio} onChange={(v) => set("municipio", v)} />
          <Campo label="IBGE" value={form.codigoMunicipio} onChange={(v) => set("codigoMunicipio", v)} />
          <Campo label="UF" value={form.uf} onChange={(v) => set("uf", v.toUpperCase())} />
          <Campo label="CEP" value={form.cep} onChange={(v) => set("cep", v)} />
          <Campo label="Telefone" value={form.fone} onChange={(v) => set("fone", v)} />
          <div className="flex items-end">
            <Button onClick={() => onSalvar({ ...form, serie: Number(form.serie) || 1 })}>Salvar emitente</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Campo({ label, value, onChange }: { label: string; value: string; onChange: (valor: string) => void }) {
  return (
    <label className="text-xs font-semibold text-neutral-500">
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100" />
    </label>
  );
}

