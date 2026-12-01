import { Check, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ErroApi } from "../../api/http";
import { useData } from "../../context/DataContext";
import { usePlanilha } from "../../context/PlanilhaContext";
import { montarClientesSaida, produtosDoDia, valorCaixaNaData, type ValorCaixa } from "../../modules/fiscal/saidas";
import { SaidaClientes } from "./SaidaClientes";
import { useToast } from "../../context/ToastContext";
import {
  apagarEntrada,
  carregarPainel,
  consultarStatusSefaz,
  definirRecebimento,
  enviarParaFinanceiro,
  lancarEntrada,
  salvarEmitente,
  salvarPrecoCaixa,
} from "../../modules/fiscal/api";
import type { EmitenteFiscal, PainelFiscal, StatusSefaz } from "../../modules/fiscal/tipos";
import { formatCurrency, formatDate, formatPreco, parsePreco } from "../../utils/format";
import { SearchInput } from "../ui/SearchInput";
import { Button } from "../ui/Button";

type Lado = "entrada" | "saida" | "valores";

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
  const [lado, setLado] = useState<Lado>("valores");
  const [painel, setPainel] = useState<PainelFiscal | null>(null);
  const [status, setStatus] = useState<StatusSefaz | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [emitenteAberto, setEmitenteAberto] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [valorEntrada, setValorEntrada] = useState("");
  const [falhaCarga, setFalhaCarga] = useState("");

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

  async function enviarFinanceiro(cliente: string, datas: string[]) {
    await enviarParaFinanceiro({ cliente, datas });
    showSuccess("Enviado para o financeiro.");
    await recarregar();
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
            envios={painel?.envios ?? []}
            destinatarios={painel?.destinatarios ?? []}
            podeEmitir={usandoBanco}
            onEmitida={recarregar}
            onPreco={gravarPreco}
            onEnviar={enviarFinanceiro}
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
  const { produtos: cadastro } = useData();
  const produtos = useMemo(() => {
    const nomes = new Map<string, string>();
    for (const produto of cadastro) {
      const nome = produto.nome?.trim();
      if (!nome) continue;
      nomes.set(nome.toLocaleLowerCase("pt-BR"), nome);
    }
    for (const nome of produtosDoDia(entradas, dia)) {
      nomes.set(nome.trim().toLocaleLowerCase("pt-BR"), nome.trim());
    }
    return [...nomes.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [cadastro, entradas, dia]);
  const [digitado, setDigitado] = useState<Record<string, string>>({});
  const [letra, setLetra] = useState("");
  const letrasComCaixa = useMemo(() => {
    const usadas = new Set<string>();
    for (const nome of produtos) usadas.add(inicialCaixa(nome));
    return usadas;
  }, [produtos]);
  const visiveis = letra ? produtos.filter((nome) => inicialCaixa(nome) === letra) : produtos;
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
        Nenhuma caixa cadastrada.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por letra">
        {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((item) => {
          const ativa = letra === item;
          const tem = letrasComCaixa.has(item);
          return (
            <button
              key={item}
              type="button"
              disabled={!tem}
              aria-pressed={ativa}
              onClick={() => setLetra((atual) => (atual === item ? "" : item))}
              className={`h-8 w-8 rounded-lg text-xs font-bold ${
                ativa
                  ? "bg-success-500 text-white"
                  : tem
                    ? "bg-success-50 text-success-700 hover:bg-success-500 hover:text-white"
                    : "bg-neutral-50 text-neutral-300"
              }`}
            >
              {item}
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-sm font-bold text-neutral-800">Valor da caixa · {formatDate(dia)}</p>
      <p className="mt-1 text-xs text-neutral-500">O valor fica salvo. Se não mudar, o dia seguinte já abre com ele.</p>
      {visiveis.length === 0 ? (
        <p className="py-8 text-center text-sm text-neutral-500">Nenhuma caixa começa com {letra}.</p>
      ) : (
        <ul className="mt-4 flex flex-wrap gap-3">
          {visiveis.map((mercadoria) => {
            const salvo = valorCaixaNaData(precos, dia, mercadoria);
            const texto = digitado[mercadoria] ?? (salvo == null ? "" : formatPreco(salvo));
            return (
              <li key={mercadoria} className="w-full sm:w-[calc(33.333%-0.5rem)]">
                <label className="block text-sm font-semibold text-neutral-800">
                  {mercadoria}
                  <input
                    inputMode="decimal"
                    placeholder="Valor da caixa"
                    aria-label={`Valor da caixa de ${mercadoria}`}
                    disabled={!podeGravar}
                    value={texto}
                    onChange={(evento) => setDigitado((estado) => ({ ...estado, [mercadoria]: evento.target.value }))}
                    onBlur={() => void confirmar(mercadoria, texto)}
                    className="mt-1 h-10 w-full rounded-lg border border-neutral-200 px-3 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:bg-neutral-50"
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function inicialCaixa(nome: string) {
  const base = nome.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return (base[0] || "").toLocaleUpperCase("pt-BR");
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

type Envio = PainelFiscal["envios"][number];

const NOTAS_EXEMPLO: Envio[] = [
  { cliente: "Alfa", data: "2026-11-30", valor: 1240, recebido: false },
  { cliente: "Alfa", data: "2026-12-01", valor: 860, recebido: false },
  {
    cliente: "Beta",
    data: "2026-11-28",
    valor: 540,
    recebido: true,
    itens: [
      { mercadoria: "tomate", quantidade: 4, valor: 320 },
      { mercadoria: "milho", quantidade: 2, valor: 220 },
    ],
  },
  {
    cliente: "Beta",
    data: "2026-11-29",
    valor: 980,
    recebido: true,
    itens: [
      { mercadoria: "repolho", quantidade: 5, valor: 700 },
      { mercadoria: "chuchu", quantidade: 4, valor: 280 },
    ],
  },
];

function produtosDaNota(
  nota: Envio,
  folhas: ReturnType<typeof montarClientesSaida>,
  precos: ValorCaixa[],
) {
  if (nota.itens?.length) return nota.itens;
  const cliente = folhas.find((item) => item.cliente.toLocaleLowerCase("pt-BR") === nota.cliente.toLocaleLowerCase("pt-BR"));
  const dia = cliente?.notas.find((item) => item.data.slice(0, 10) === nota.data.slice(0, 10));
  return (dia?.itens ?? []).map((item) => {
    const unitario = valorCaixaNaData(precos, nota.data, item.mercadoria);
    return {
      mercadoria: item.mercadoria,
      quantidade: item.quantidade,
      valor: unitario == null ? 0 : Math.round(item.quantidade * unitario * 100) / 100,
    };
  });
}

function agruparEnvios(envios: Envio[]) {
  const grupos = new Map<string, { cliente: string; notas: Envio[] }>();
  for (const envio of envios) {
    const chave = envio.cliente.toLocaleLowerCase("pt-BR");
    const grupo = grupos.get(chave) ?? { cliente: envio.cliente, notas: [] };
    grupo.notas.push(envio);
    grupos.set(chave, grupo);
  }
  return [...grupos.values()]
    .map((grupo) => ({ ...grupo, notas: grupo.notas.sort((a, b) => b.data.localeCompare(a.data)) }))
    .sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
}

export function ListaFinanceiro({ dia }: { dia: string }) {
  const { usandoBanco, entradas } = usePlanilha();
  const { showError } = useToast();
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [exemplos, setExemplos] = useState<Envio[]>(NOTAS_EXEMPLO);
  const [aberto, setAberto] = useState("Alfa");
  const [pagos, setPagos] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [marcando, setMarcando] = useState("");
  const [buscaDia, setBuscaDia] = useState<Record<string, string>>({});
  const [notaAberta, setNotaAberta] = useState("");
  const [precos, setPrecos] = useState<ValorCaixa[]>([]);
  const notasDaFolha = useMemo(() => montarClientesSaida(entradas), [entradas]);

  async function carregar() {
    const dados = await carregarPainel(dia);
    setEnvios(dados.envios ?? []);
    setPrecos(dados.precos ?? []);
  }

  useEffect(() => {
    if (!usandoBanco) return;
    let cancelado = false;
    carregarPainel(dia)
      .then((dados) => {
        if (!cancelado) {
          setEnvios(dados.envios ?? []);
          setPrecos(dados.precos ?? []);
        }
      })
      .catch((erro) => {
        if (!cancelado) showError(textoErro(erro));
      });
    return () => {
      cancelado = true;
    };
  }, [dia, usandoBanco]);

  const grupos = agruparEnvios([...envios, ...exemplos].filter((item) => item.recebido === pagos));

  async function receber(cliente: string, datas: string[]) {
    setMarcando(cliente);
    const exemplosDoCliente = new Set(
      exemplos.filter((item) => item.cliente.toLocaleLowerCase("pt-BR") === cliente.toLocaleLowerCase("pt-BR")).map((item) => item.data),
    );
    const datasExemplo = datas.filter((data) => exemplosDoCliente.has(data));
    const datasReais = datas.filter((data) => !exemplosDoCliente.has(data));
    if (datasExemplo.length > 0) {
      setExemplos((atual) => atual.map((item) => (
        item.cliente.toLocaleLowerCase("pt-BR") === cliente.toLocaleLowerCase("pt-BR") && datasExemplo.includes(item.data)
          ? { ...item, recebido: true }
          : item
      )));
    }
    setMarcados((atual) => atual.filter((item) => !datas.some((data) => item === `${cliente}|${data}`)));
    try {
      if (datasReais.length > 0) {
        await definirRecebimento({ cliente, datas: datasReais, recebido: true });
        await carregar();
      }
    } catch (erro) {
      showError(textoErro(erro));
    } finally {
      setMarcando("");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => {
            setPagos((atual) => !atual);
            setAberto("");
          }}
          className={`rounded-lg px-4 py-2 text-sm font-bold ${
            pagos ? "bg-success-500 text-white" : "border border-success-500 text-success-700 hover:bg-success-50"
          }`}
        >
          {pagos ? "Notas em aberto" : "Consultar notas pagas"}
        </button>
      </div>
      {grupos.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-12 text-center text-sm text-neutral-500">
          {pagos ? "Nenhuma nota paga." : "Nenhuma nota enviada. Elas aparecem aqui depois de salvar na emissão."}
        </div>
      ) : pagos ? (
        <div className="flex flex-col gap-3">
          {grupos.map((grupo) => {
            const total = grupo.notas.reduce((soma, nota) => soma + nota.valor, 0);
            const busca = buscaDia[grupo.cliente] ?? "";
            const notas = grupo.notas.filter((nota) => {
              const texto = busca.trim().toLowerCase();
              if (!texto) return true;
              return formatDate(nota.data).toLowerCase().includes(texto);
            });
            return (
              <div key={grupo.cliente} className="overflow-hidden rounded-2xl border border-success-500/20 bg-success-50">
                <button
                  type="button"
                  onClick={() => setAberto((atual) => (atual === grupo.cliente ? "" : grupo.cliente))}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                >
                  <span className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                    <Check size={16} strokeWidth={2.6} className="text-success-600" />
                    {grupo.cliente}
                  </span>
                  <span className="text-xs font-semibold text-success-700">
                    {grupo.notas.length} {grupo.notas.length === 1 ? "nota" : "notas"} · {formatCurrency(total)}
                  </span>
                </button>
                {aberto === grupo.cliente && (
                  <div className="border-t border-neutral-100 px-4 py-3">
                    <SearchInput
                      value={busca}
                      onChange={(valor) => setBuscaDia((atual) => ({ ...atual, [grupo.cliente]: valor }))}
                      placeholder="Pesquisar por dia, ex. 30/11/2026"
                    />
                    {notas.length === 0 ? (
                      <p className="py-6 text-center text-sm text-neutral-500">Nenhuma nota nesse dia.</p>
                    ) : (
                      <ul className="mt-3">
                        {notas.map((nota) => {
                          const id = `${grupo.cliente}|${nota.data}`;
                          const aberta = notaAberta === id;
                          const produtos = produtosDaNota(nota, notasDaFolha, precos);
                          return (
                            <li key={nota.data} className="mt-2 overflow-hidden rounded-xl bg-white/70">
                              <button
                                type="button"
                                onClick={() => setNotaAberta((atual) => (atual === id ? "" : id))}
                                className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
                              >
                                <span className="flex items-center gap-2 text-sm font-bold text-neutral-800">
                                  <Check size={15} strokeWidth={2.6} className="text-success-600" />
                                  Nota do dia {formatDate(nota.data)}
                                </span>
                                <span className="text-sm font-semibold text-neutral-800">{formatCurrency(nota.valor)}</span>
                              </button>
                              {aberta && (
                                <ul className="border-t border-success-500/10 px-3 py-2">
                                  {produtos.length === 0 ? (
                                    <li className="py-2 text-sm text-neutral-500">Os produtos desta nota não estão mais na folha.</li>
                                  ) : (
                                    produtos.map((item) => (
                                      <li key={item.mercadoria} className="flex items-center justify-between gap-3 py-1.5 text-sm text-neutral-700">
                                        <span>{item.quantidade} cx de {item.mercadoria}</span>
                                        <span className="font-semibold text-neutral-800">{formatCurrency(item.valor)}</span>
                                      </li>
                                    ))
                                  )}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {grupos.map((grupo) => {
            const total = grupo.notas.reduce((soma, nota) => soma + nota.valor, 0);
            const selecionadas = grupo.notas.filter((nota) => marcados.includes(`${grupo.cliente}|${nota.data}`));
            return (
              <div key={grupo.cliente} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
                <button
                  type="button"
                  onClick={() => setAberto((atual) => (atual === grupo.cliente ? "" : grupo.cliente))}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-neutral-50"
                >
                  <span className="text-sm font-bold text-neutral-800">{grupo.cliente}</span>
                  <span className="rounded-full bg-success-50 px-2.5 py-1 text-xs font-bold text-success-700">
                    {grupo.notas.length} {grupo.notas.length === 1 ? "nota" : "notas"}
                  </span>
                </button>
                {aberto === grupo.cliente && (
                  <div className="border-t border-neutral-100">
                    {grupo.notas.map((nota) => {
                      const id = `${grupo.cliente}|${nota.data}`;
                      return (
                        <div key={nota.data} className="flex items-center gap-3 border-t border-neutral-100 px-4 py-3">
                          {!pagos && (
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-brand-600"
                              checked={marcados.includes(id)}
                              aria-label={`Selecionar nota do dia ${formatDate(nota.data)}`}
                              onChange={() => setMarcados((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]))}
                            />
                          )}
                          <span className="min-w-0 flex-1 text-sm font-bold text-neutral-800">Nota do dia {formatDate(nota.data)}</span>
                          <span className="text-sm font-semibold text-neutral-800">{formatCurrency(nota.valor)}</span>
                        </div>
                      );
                    })}
                    {grupo.notas.length > 1 && (
                      <p className="border-t border-neutral-100 px-4 py-3 text-sm font-bold text-neutral-800">Total {formatCurrency(total)}</p>
                    )}
                    {!pagos && (
                      <div className="border-t border-neutral-100 px-4 py-3">
                        <button
                          type="button"
                          disabled={marcando === grupo.cliente || selecionadas.length === 0}
                          onClick={() => void receber(grupo.cliente, selecionadas.map((nota) => nota.data))}
                          className="inline-flex h-9 items-center rounded-lg bg-success-500 px-3 text-sm font-bold text-white hover:bg-success-600 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {marcando === grupo.cliente ? "Salvando…" : "Recebido"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

