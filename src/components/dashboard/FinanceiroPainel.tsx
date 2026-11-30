import { FileDown, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ErroApi } from "../../api/http";
import { useData } from "../../context/DataContext";
import { usePlanilha } from "../../context/PlanilhaContext";
import { useToast } from "../../context/ToastContext";
import {
  apagarEntrada,
  baixarDanfe,
  baixarXml,
  cancelarNota,
  carregarPainel,
  cartaCorrecao,
  consultarNota,
  consultarStatusSefaz,
  emitirNota,
  inutilizarFaixa,
  lancarEntrada,
  salvarEmitente,
  salvarProduto,
} from "../../modules/fiscal/api";
import type {
  DestinatarioFiscal,
  EmitenteFiscal,
  PainelFiscal,
  ProdutoFiscal,
  StatusSefaz,
} from "../../modules/fiscal/tipos";
import { formatCurrency } from "../../utils/format";
import { Button } from "../ui/Button";

type Lado = "entrada" | "saida";

const DESTINO_VAZIO: DestinatarioFiscal = {
  cliente: "",
  documento: "",
  logradouro: "",
  numero: "",
  bairro: "",
  municipio: "",
  codigoMunicipio: "",
  uf: "RJ",
  cep: "",
};

function textoErro(erro: unknown) {
  return erro instanceof ErroApi ? erro.message : "Não deu para concluir agora.";
}

export function FinanceiroPainel({ dia }: { dia: string }) {
  const { usandoBanco } = usePlanilha();
  const { clientes } = useData();
  const { showSuccess, showError } = useToast();
  const [lado, setLado] = useState<Lado>("saida");
  const [painel, setPainel] = useState<PainelFiscal | null>(null);
  const [status, setStatus] = useState<StatusSefaz | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [emitenteAberto, setEmitenteAberto] = useState(false);
  const [clienteNota, setClienteNota] = useState("");
  const [destino, setDestino] = useState<DestinatarioFiscal>(DESTINO_VAZIO);
  const [emitindo, setEmitindo] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [valorEntrada, setValorEntrada] = useState("");
  const [acao, setAcao] = useState("");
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

  const notasDoCliente = useMemo(() => {
    const mapa = new Map<string, PainelFiscal["notas"][number]>();
    for (const nota of painel?.notas ?? []) {
      const chave = nota.clienteNome.toLocaleLowerCase("pt-BR");
      const atual = mapa.get(chave);
      if (!atual || (nota.status === "autorizada" && atual.status !== "autorizada")) mapa.set(chave, nota);
    }
    return mapa;
  }, [painel]);

  function abrirNota(cliente: string) {
    const salvo = painel?.destinatarios.find((item) => item.cliente.toLocaleLowerCase("pt-BR") === cliente.toLocaleLowerCase("pt-BR"));
    const cadastro = clientes.find((item) => item.nome.toLocaleLowerCase("pt-BR") === cliente.toLocaleLowerCase("pt-BR"));
    setClienteNota(cliente);
    setDestino({
      ...DESTINO_VAZIO,
      ...salvo,
      cliente,
      documento: salvo?.documento || cadastro?.documento || "",
      logradouro: salvo?.logradouro || cadastro?.endereco || "",
      municipio: salvo?.municipio || cadastro?.cidade || "",
      uf: salvo?.uf || painel?.emitente.uf || "RJ",
    });
  }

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

  async function gravarNcm(mercadoria: string, ncm: string, cfop: string) {
    const base = painel?.produtos.find((item) => item.mercadoria.toLocaleLowerCase("pt-BR") === mercadoria.toLocaleLowerCase("pt-BR"));
    const produto: ProdutoFiscal = {
      mercadoria,
      ncm,
      cfop: cfop || "5102",
      cest: base?.cest || "",
      origem: base?.origem || "0",
      csosn: base?.csosn || "102",
      cstPis: base?.cstPis || "07",
      cstCofins: base?.cstCofins || "07",
      cstIbs: base?.cstIbs || "000",
      cClassTrib: base?.cClassTrib || "000001",
      aliqIbsUf: base?.aliqIbsUf ?? 0.1,
      aliqIbsMun: base?.aliqIbsMun ?? 0,
      aliqCbs: base?.aliqCbs ?? 0.9,
    };
    try {
      const salvo = await salvarProduto(produto);
      setPainel((atual) => {
        if (!atual) return atual;
        const resto = atual.produtos.filter((item) => item.mercadoria.toLocaleLowerCase("pt-BR") !== mercadoria.toLocaleLowerCase("pt-BR"));
        return { ...atual, produtos: [...resto, salvo] };
      });
    } catch (erro) {
      showError(textoErro(erro));
    }
  }

  async function emitir() {
    setEmitindo(true);
    try {
      const nota = await emitirNota({ data: dia, cliente: clienteNota, destinatario: { ...destino, cliente: clienteNota } });
      showSuccess(nota.motivo || "NF-e autorizada.");
      setClienteNota("");
      await recarregar();
    } catch (erro) {
      showError(textoErro(erro));
      await recarregar().catch(() => undefined);
    } finally {
      setEmitindo(false);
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
        {painel && (
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">
            {painel.ambiente === 2 ? "Homologação · sem valor fiscal" : "Produção"} · {painel.uf}
          </p>
        )}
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

      {lado === "saida" && usandoBanco && painel && (
        <div className="flex flex-col gap-5">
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

          <EmitenteForm
            emitente={painel.emitente}
            aberto={emitenteAberto}
            onAbrir={setEmitenteAberto}
            onSalvar={(emitente) => void gravarEmitente(emitente)}
          />

          <div className="flex flex-col gap-4">
            {painel.vendas.length === 0 ? (
              <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-12 text-center text-sm text-neutral-500">
                Nenhuma saída com cliente neste dia. Lance o destino na folha para emitir a nota.
              </div>
            ) : (
              painel.vendas.map((venda) => {
                const nota = notasDoCliente.get(venda.cliente.toLocaleLowerCase("pt-BR"));
                const aberta = clienteNota === venda.cliente;
                return (
                  <div key={venda.cliente} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <h3 className="text-sm font-bold text-neutral-800">{venda.cliente}</h3>
                        <p className="text-xs text-neutral-500">
                          {venda.caixas} cx · {formatCurrency(venda.total)}
                          {venda.semPreco ? " · tem caixa sem preço" : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {nota && <Selo status={nota.status} cstat={nota.cstat} />}
                        {nota?.status !== "autorizada" && (
                          <Button size="sm" onClick={() => (aberta ? setClienteNota("") : abrirNota(venda.cliente))} disabled={venda.semPreco}>
                            Emitir NF-e
                          </Button>
                        )}
                      </div>
                    </div>
                    <ul className="border-t border-neutral-100 px-4 py-2 text-sm text-neutral-600">
                      {venda.itens.map((item, indice) => (
                        <li key={`${item.mercadoria}-${item.qualidade}-${indice}`} className="flex justify-between gap-3 py-1">
                          <span>
                            {item.quantidade} cx {item.mercadoria}
                            {item.qualidade === "fraca" ? " fraco" : ""}
                          </span>
                          <span className="font-semibold text-neutral-800">{item.semPreco ? "sem preço" : formatCurrency(item.valor)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="border-t border-neutral-100 px-4 py-3">
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-neutral-400">NCM e CFOP</p>
                      <div className="flex flex-col gap-2">
                        {[...new Set(venda.itens.map((item) => item.mercadoria))].map((mercadoria) => {
                          const fiscal = painel.produtos.find((item) => item.mercadoria.toLocaleLowerCase("pt-BR") === mercadoria.toLocaleLowerCase("pt-BR"));
                          return (
                            <ProdutoLinha
                              key={mercadoria}
                              mercadoria={mercadoria}
                              ncm={fiscal?.ncm || ""}
                              cfop={fiscal?.cfop || "5102"}
                              onSalvar={(ncm, cfop) => void gravarNcm(mercadoria, ncm, cfop)}
                            />
                          );
                        })}
                      </div>
                    </div>
                    {aberta && (
                      <DestinoForm
                        destino={destino}
                        emitindo={emitindo}
                        rotulo={painel.ambiente === 1 ? "Emitir NF-e" : "Emitir em homologação"}
                        onChange={setDestino}
                        onEmitir={() => void emitir()}
                      />
                    )}
                    {nota && <NotaAcoes nota={nota} acao={acao} setAcao={setAcao} onMudou={recarregar} />}
                  </div>
                );
              })
            )}
          </div>

          <Inutilizar onFeito={(mensagem) => showSuccess(mensagem)} onErro={(mensagem) => showError(mensagem)} />
        </div>
      )}
    </div>
  );
}

function Selo({ status, cstat }: { status: string; cstat: string }) {
  const cor =
    status === "autorizada"
      ? "bg-success-50 text-success-700"
      : status === "cancelada"
        ? "bg-neutral-100 text-neutral-600"
        : "bg-danger-50 text-danger-600";
  return (
    <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${cor}`}>
      {status}
      {cstat ? ` ${cstat}` : ""}
    </span>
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

function ProdutoLinha({
  mercadoria,
  ncm,
  cfop,
  onSalvar,
}: {
  mercadoria: string;
  ncm: string;
  cfop: string;
  onSalvar: (ncm: string, cfop: string) => void;
}) {
  const [ncmLocal, setNcm] = useState(ncm);
  const [cfopLocal, setCfop] = useState(cfop);
  useEffect(() => {
    setNcm(ncm);
    setCfop(cfop);
  }, [ncm, cfop]);
  return (
    <div className="flex flex-wrap items-end gap-2">
      <p className="min-w-[8rem] flex-1 text-sm font-semibold text-neutral-700">{mercadoria}</p>
      <Campo label="NCM" value={ncmLocal} onChange={setNcm} />
      <Campo label="CFOP" value={cfopLocal} onChange={setCfop} />
      <Button size="sm" variant="outline" onClick={() => onSalvar(ncmLocal, cfopLocal)}>Salvar</Button>
    </div>
  );
}

function DestinoForm({
  destino,
  emitindo,
  rotulo,
  onChange,
  onEmitir,
}: {
  destino: DestinatarioFiscal;
  emitindo: boolean;
  rotulo: string;
  onChange: (destino: DestinatarioFiscal) => void;
  onEmitir: () => void;
}) {
  const set = (chave: keyof DestinatarioFiscal, valor: string) => onChange({ ...destino, [chave]: valor });
  return (
    <div className="border-t border-success-500/20 bg-success-50 px-4 py-3">
      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-success-700">Destinatário da NF-e</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Campo label="CPF ou CNPJ" value={destino.documento} onChange={(v) => set("documento", v)} />
        <Campo label="Logradouro" value={destino.logradouro} onChange={(v) => set("logradouro", v)} />
        <Campo label="Número" value={destino.numero} onChange={(v) => set("numero", v)} />
        <Campo label="Bairro" value={destino.bairro} onChange={(v) => set("bairro", v)} />
        <Campo label="Município" value={destino.municipio} onChange={(v) => set("municipio", v)} />
        <Campo label="IBGE" value={destino.codigoMunicipio} onChange={(v) => set("codigoMunicipio", v)} />
        <Campo label="UF" value={destino.uf} onChange={(v) => set("uf", v.toUpperCase())} />
        <Campo label="CEP" value={destino.cep} onChange={(v) => set("cep", v)} />
      </div>
      <div className="mt-3">
        <Button onClick={onEmitir} disabled={emitindo}>{emitindo ? "Emitindo…" : rotulo}</Button>
      </div>
    </div>
  );
}

function NotaAcoes({
  nota,
  acao,
  setAcao,
  onMudou,
}: {
  nota: PainelFiscal["notas"][number];
  acao: string;
  setAcao: (valor: string) => void;
  onMudou: () => Promise<void>;
}) {
  const { showError, showSuccess } = useToast();
  const [texto, setTexto] = useState("");
  const aberto = acao.startsWith(nota.id);
  async function rodar(fn: () => Promise<unknown>, ok: string) {
    try {
      await fn();
      showSuccess(ok);
      setAcao("");
      setTexto("");
      await onMudou();
    } catch (erro) {
      showError(textoErro(erro));
    }
  }
  return (
    <div className="border-t border-neutral-100 px-4 py-3">
      {nota.motivo && <p className="mb-2 text-xs text-neutral-500">{nota.motivo}</p>}
      {nota.chave && <p className="mb-2 font-mono text-[11px] text-neutral-400">{nota.chave}</p>}
      <div className="flex flex-wrap gap-2">
        {nota.temDanfe && (
          <Button size="sm" variant="outline" icon={<FileDown size={14} />} onClick={() => void baixarDanfe(nota.id, nota.chave).catch((erro) => showError(textoErro(erro)))}>
            DANFE
          </Button>
        )}
        {nota.temXml && (
          <Button size="sm" variant="outline" onClick={() => void baixarXml(nota.id, nota.chave).catch((erro) => showError(textoErro(erro)))}>
            procNFe.xml
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => void rodar(() => consultarNota(nota.id), "Consulta atualizada.")}>Consultar</Button>
        {nota.status === "autorizada" && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setAcao(aberto && acao.endsWith("cancelar") ? "" : `${nota.id}:cancelar`)}>Cancelar</Button>
            <Button size="sm" variant="ghost" onClick={() => setAcao(aberto && acao.endsWith("carta") ? "" : `${nota.id}:carta`)}>Carta de correção</Button>
          </>
        )}
      </div>
      {aberto && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="min-w-[16rem] flex-1 text-xs font-semibold text-neutral-500">
            {acao.endsWith("cancelar") ? "Justificativa (mínimo 15)" : "Correção (mínimo 15)"}
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm" />
          </label>
          <Button
            size="sm"
            variant={acao.endsWith("cancelar") ? "danger" : "primary"}
            onClick={() =>
              void rodar(
                () => (acao.endsWith("cancelar") ? cancelarNota(nota.id, texto) : cartaCorrecao(nota.id, texto)),
                acao.endsWith("cancelar") ? "Cancelamento enviado." : "Carta de correção enviada.",
              )
            }
          >
            Confirmar
          </Button>
        </div>
      )}
    </div>
  );
}

function Inutilizar({ onFeito, onErro }: { onFeito: (mensagem: string) => void; onErro: (mensagem: string) => void }) {
  const [serie, setSerie] = useState("1");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [texto, setTexto] = useState("");
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <p className="text-sm font-bold text-neutral-800">Inutilizar numeração</p>
      <p className="text-xs text-neutral-500">Use quando um número ficou pulado e não vai virar nota.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Campo label="Série" value={serie} onChange={setSerie} />
        <Campo label="De" value={de} onChange={setDe} />
        <Campo label="Até" value={ate} onChange={setAte} />
        <label className="min-w-[16rem] flex-1 text-xs font-semibold text-neutral-500">
          Justificativa
          <input value={texto} onChange={(e) => setTexto(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-neutral-200 px-3 text-sm" />
        </label>
        <Button
          variant="outline"
          onClick={() =>
            void inutilizarFaixa({ serie: Number(serie) || 1, numeroIni: Number(de), numeroFim: Number(ate), justificativa: texto })
              .then((res) => onFeito(res.motivo))
              .catch((erro) => onErro(textoErro(erro)))
          }
        >
          Inutilizar
        </Button>
      </div>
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
