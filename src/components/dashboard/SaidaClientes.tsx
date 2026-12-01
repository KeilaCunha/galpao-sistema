import { useMemo, useState } from "react";
import { ErroApi } from "../../api/http";
import { useData } from "../../context/DataContext";
import { useToast } from "../../context/ToastContext";
import { baixarDanfe, emitirNota } from "../../modules/fiscal/api";
import { montarClientesSaida, valorCaixaNaData, type ValorCaixa } from "../../modules/fiscal/saidas";
import type { DestinatarioFiscal, NotaFiscalResumo } from "../../modules/fiscal/tipos";
import type { EntradaLancamento } from "../../types";
import { formatCurrency, formatDate, formatPreco, parsePreco } from "../../utils/format";
import { Button } from "../ui/Button";

const VAZIO: DestinatarioFiscal = {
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

function textoErro(erro: unknown, fallback = "Não deu para concluir agora.") {
  return erro instanceof ErroApi ? erro.message : fallback;
}

function chaveDia(cliente: string, data: string) {
  return `${cliente.toLocaleLowerCase("pt-BR")}|${data.slice(0, 10)}`;
}

export function SaidaClientes({
  entradas,
  dia,
  notas,
  precos,
  envios,
  destinatarios,
  podeEmitir,
  onEmitida,
  onPreco,
  onEnviar,
}: {
  entradas: EntradaLancamento[];
  dia: string;
  notas: NotaFiscalResumo[];
  precos: ValorCaixa[];
  envios: { cliente: string; data: string }[];
  destinatarios: DestinatarioFiscal[];
  podeEmitir: boolean;
  onEmitida: () => Promise<void>;
  onPreco: (data: string, mercadoria: string, valor: number | null) => Promise<void>;
  onEnviar: (cliente: string, datas: string[]) => Promise<void>;
}) {
  const { clientes } = useData();
  const { showError, showSuccess } = useToast();
  const [aberto, setAberto] = useState("");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [emitindo, setEmitindo] = useState(false);
  const [destino, setDestino] = useState<DestinatarioFiscal>(VAZIO);
  const [formulario, setFormulario] = useState(false);
  const [baixando, setBaixando] = useState("");
  const [enviando, setEnviando] = useState("");
  const [digitado, setDigitado] = useState<Record<string, string>>({});

  const grupos = useMemo(() => montarClientesSaida(entradas), [entradas]);
  const pagos = useMemo(() => {
    const marcas = new Set<string>();
    for (const nota of notas) {
      if (!nota.pago || nota.status !== "autorizada") continue;
      for (const data of nota.datas?.length ? nota.datas : [nota.data]) {
        if (data) marcas.add(chaveDia(nota.clienteNome, data));
      }
    }
    return marcas;
  }, [notas]);
  const enviados = useMemo(() => new Set(envios.map((item) => chaveDia(item.cliente, item.data))), [envios]);
  const visiveis = useMemo(
    () =>
      grupos
        .map((grupo) => ({
          ...grupo,
          notas: grupo.notas.filter((nota) => !pagos.has(chaveDia(grupo.cliente, nota.data)) && !enviados.has(chaveDia(grupo.cliente, nota.data))),
        }))
        .filter((grupo) => grupo.notas.length > 0),
    [grupos, pagos, enviados],
  );
  const notasPorDia = useMemo(() => {
    const mapa = new Map<string, NotaFiscalResumo>();
    for (const nota of notas) {
      if (nota.status !== "autorizada") continue;
      for (const data of nota.datas?.length ? nota.datas : [nota.data]) {
        if (data) mapa.set(chaveDia(nota.clienteNome, data), nota);
      }
    }
    return mapa;
  }, [notas]);
  function alternar(cliente: string, data: string) {
    const id = `${cliente}|${data}`;
    setMarcados((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]));
  }

  function abrir(cliente: string) {
    const proximo = aberto === cliente ? "" : cliente;
    setAberto(proximo);
    setFormulario(false);
    if (!proximo) return;
    const salvo = destinatarios.find((item) => item.cliente.toLocaleLowerCase("pt-BR") === cliente.toLocaleLowerCase("pt-BR"));
    const cadastro = clientes.find((item) => item.nome.toLocaleLowerCase("pt-BR") === cliente.toLocaleLowerCase("pt-BR"));
    setDestino({
      ...VAZIO,
      ...salvo,
      cliente,
      documento: salvo?.documento || cadastro?.documento || "",
      logradouro: salvo?.logradouro || cadastro?.endereco || "",
      municipio: salvo?.municipio || cadastro?.cidade || "",
      uf: salvo?.uf || "RJ",
    });
  }

  async function enviar(cliente: string, datas: string[]) {
    if (!datas.length) return;
    setEnviando(cliente);
    try {
      await onEnviar(cliente, datas);
    } catch (erro) {
      showError(textoErro(erro, "Não deu para enviar ao financeiro."));
    } finally {
      setEnviando("");
    }
  }

  async function baixar(nota: NotaFiscalResumo) {
    setBaixando(nota.id);
    try {
      await baixarDanfe(nota.id, nota.chave);
    } catch (erro) {
      showError(textoErro(erro, "Não deu para baixar o PDF."));
    } finally {
      setBaixando("");
    }
  }

  async function gravarPreco(data: string, mercadoria: string, texto: string) {
    const valor = parsePreco(texto);
    const atual = valorCaixaNaData(precos, data, mercadoria);
    const chave = `${data.slice(0, 10)}|${mercadoria.trim().toLocaleLowerCase("pt-BR")}`;
    if (valor === atual) {
      setDigitado((estado) => {
        const proximo = { ...estado };
        delete proximo[chave];
        return proximo;
      });
      return;
    }
    try {
      await onPreco(data, mercadoria, valor);
      setDigitado((estado) => {
        const proximo = { ...estado };
        delete proximo[chave];
        return proximo;
      });
    } catch (erro) {
      showError(textoErro(erro, "Não deu para gravar o valor da caixa."));
    }
  }

  async function emitir(cliente: string) {
    const datas = marcados.filter((item) => item.startsWith(`${cliente}|`)).map((item) => item.split("|")[1]).sort();
    if (!datas.length) return;
    setEmitindo(true);
    try {
      const nota = await emitirNota({ data: datas[datas.length - 1], datas, cliente, destinatario: { ...destino, cliente } });
      showSuccess(nota.motivo || "NF-e autorizada.");
      setMarcados((atual) => atual.filter((item) => !item.startsWith(`${cliente}|`)));
      setFormulario(false);
      await onEmitida();
    } catch (erro) {
      showError(textoErro(erro, "Não deu para emitir a nota."));
    } finally {
      setEmitindo(false);
    }
  }

  if (visiveis.length === 0) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-12 text-center text-sm text-neutral-500">
        {grupos.length > 0
          ? "As notas enviadas estão na aba Financeiro."
          : "Nenhum cliente com destino. Informe o destino na folha do dia para ele aparecer aqui."}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {visiveis.map((grupo) => {
        const expandido = aberto === grupo.cliente;
        const selecionadas = marcados.filter((item) => item.startsWith(`${grupo.cliente}|`));
        const diasEmitidos = grupo.notas.filter((nota) => notasPorDia.has(chaveDia(grupo.cliente, nota.data))).map((nota) => nota.data);
        const todosJaEmitidos = diasEmitidos.length === grupo.notas.length;
        return (
          <div key={grupo.cliente} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
            <button
              type="button"
              onClick={() => abrir(grupo.cliente)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-neutral-50"
            >
              <span className="text-sm font-bold text-neutral-800">{grupo.cliente}</span>
              <span className="rounded-full bg-success-50 px-2.5 py-1 text-xs font-bold text-success-700">
                {grupo.notas.length} {grupo.notas.length === 1 ? "nota" : "notas"}
              </span>
            </button>
            {expandido && (
              <div className="border-t border-neutral-100">
                {grupo.notas.map((nota) => {
                  const id = `${grupo.cliente}|${nota.data}`;
                  const emitida = notasPorDia.get(chaveDia(grupo.cliente, nota.data));
                  const linhas = nota.itens.map((item) => {
                    const chave = `${nota.data.slice(0, 10)}|${item.mercadoria.trim().toLocaleLowerCase("pt-BR")}`;
                    const unitario = valorCaixaNaData(precos, nota.data, item.mercadoria);
                    const texto = digitado[chave] ?? (unitario == null ? "" : formatPreco(unitario));
                    const digitadoUnitario = digitado[chave] == null ? unitario : parsePreco(texto);
                    const total = digitadoUnitario == null ? null : Math.round(item.quantidade * digitadoUnitario * 100) / 100;
                    return { item, chave, texto, total };
                  });
                  const totais = linhas.flatMap((linha) => (linha.total == null ? [] : [linha.total]));
                  const totalNota = totais.reduce((soma, valor) => soma + valor, 0);
                  return (
                    <div key={nota.data} className={`border-t border-neutral-100 px-4 py-3 ${nota.data === dia ? "bg-brand-50/40" : ""}`}>
                      <div className="flex items-start gap-3">
                        <label className="mt-1">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-brand-600"
                            checked={selecionadas.includes(id)}
                            disabled={Boolean(emitida)}
                            onChange={() => alternar(grupo.cliente, nota.data)}
                          />
                        </label>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-neutral-800">Nota do dia {formatDate(nota.data)}</span>
                            <span className="text-xs font-semibold text-neutral-400">
                              {nota.caixas} cx
                              {emitida && (
                                <>
                                  {" "}
                                  <button
                                    type="button"
                                    className="font-bold text-success-700 underline-offset-2 hover:underline disabled:opacity-50"
                                    disabled={baixando === emitida.id}
                                    onClick={() => void baixar(emitida)}
                                  >
                                    {baixando === emitida.id ? "baixando…" : "nf-e já emitida"}
                                  </button>
                                </>
                              )}
                            </span>
                          </span>
                          <ul className="mt-2 flex flex-col gap-2">
                            {linhas.map((linha) => (
                              <li key={linha.item.mercadoria} className="flex flex-wrap items-center gap-2">
                                <span className="min-w-[7rem] text-sm text-neutral-700">
                                  {linha.item.quantidade} cx de {linha.item.mercadoria}
                                </span>
                                <input
                                  inputMode="decimal"
                                  placeholder="Valor da caixa"
                                  aria-label={`Valor da caixa de ${linha.item.mercadoria}`}
                                  disabled={!podeEmitir}
                                  value={linha.texto}
                                  onChange={(evento) => setDigitado((estado) => ({ ...estado, [linha.chave]: evento.target.value }))}
                                  onBlur={() => void gravarPreco(nota.data, linha.item.mercadoria, linha.texto)}
                                  className="h-9 w-32 rounded-lg border border-neutral-200 px-2 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:bg-neutral-50"
                                />
                                {linha.total != null && (
                                  <span className="text-sm font-semibold text-neutral-800">{formatCurrency(linha.total)}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                          {nota.itens.length > 1 && totais.length > 0 && (
                            <p className="mt-2 text-sm font-bold text-neutral-800">Total {formatCurrency(Math.round(totalNota * 100) / 100)}</p>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center gap-3 border-t border-neutral-100 px-4 py-3">
                  <Button
                    size="sm"
                    disabled={!podeEmitir || enviando === grupo.cliente}
                    onClick={() => {
                      const datas = selecionadas.length > 0 ? selecionadas.map((item) => item.split("|")[1]) : grupo.notas.map((nota) => nota.data);
                      const semPreco = datas.some((data) => {
                        const nota = grupo.notas.find((item) => item.data === data);
                        return nota?.itens.some((item) => {
                          const chave = `${data.slice(0, 10)}|${item.mercadoria.trim().toLocaleLowerCase("pt-BR")}`;
                          const valor = digitado[chave] == null ? valorCaixaNaData(precos, data, item.mercadoria) : parsePreco(digitado[chave]);
                          return valor == null;
                        });
                      });
                      if (semPreco) {
                        showError("Preencha o valor da caixa antes de enviar.");
                        return;
                      }
                      void enviar(grupo.cliente, datas);
                    }}
                  >
                    {enviando === grupo.cliente ? "Enviando…" : "Salvar e enviar para financeiro"}
                  </Button>
                  {!formulario ? (
                    !todosJaEmitidos && (
                      <Button
                        size="sm"
                        disabled={!podeEmitir || selecionadas.every((item) => diasEmitidos.includes(item.split("|")[1]))}
                        onClick={() => setFormulario(true)}
                      >
                        {`Emitir NF-e${selecionadas.filter((item) => !diasEmitidos.includes(item.split("|")[1])).length > 1 ? ` · ${selecionadas.filter((item) => !diasEmitidos.includes(item.split("|")[1])).length} dias` : ""}`}
                      </Button>
                    )
                  ) : (
                    <div className="rounded-xl bg-success-50 px-3 py-3">
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-success-700">
                        Uma nota para {selecionadas.length} {selecionadas.length === 1 ? "dia" : "dias"}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <Campo label="CPF ou CNPJ" value={destino.documento} onChange={(valor) => setDestino({ ...destino, documento: valor })} />
                        <Campo label="Logradouro" value={destino.logradouro} onChange={(valor) => setDestino({ ...destino, logradouro: valor })} />
                        <Campo label="Número" value={destino.numero} onChange={(valor) => setDestino({ ...destino, numero: valor })} />
                        <Campo label="Bairro" value={destino.bairro} onChange={(valor) => setDestino({ ...destino, bairro: valor })} />
                        <Campo label="Município" value={destino.municipio} onChange={(valor) => setDestino({ ...destino, municipio: valor })} />
                        <Campo label="IBGE" value={destino.codigoMunicipio} onChange={(valor) => setDestino({ ...destino, codigoMunicipio: valor })} />
                        <Campo label="UF" value={destino.uf} onChange={(valor) => setDestino({ ...destino, uf: valor.toUpperCase() })} />
                        <Campo label="CEP" value={destino.cep} onChange={(valor) => setDestino({ ...destino, cep: valor })} />
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Button size="sm" disabled={emitindo} onClick={() => void emitir(grupo.cliente)}>
                          {emitindo ? "Emitindo…" : "Confirmar emissão"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setFormulario(false)}>Cancelar</Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Campo({ label, value, onChange }: { label: string; value: string; onChange: (valor: string) => void }) {
  return (
    <label className="text-xs font-semibold text-neutral-500">
      {label}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
      />
    </label>
  );
}
