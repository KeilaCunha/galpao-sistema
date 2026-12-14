import { Check, ChevronDown, ClipboardList, Pencil, Plus, Scale, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AutorizarModal } from "../auth/AutorizarModal";
import { CampoTravado } from "../auth/CampoTravado";
import { useAuth } from "../../context/AuthContext";
import { useData } from "../../context/DataContext";
import { usePlanilha } from "../../context/PlanilhaContext";
import { useToast } from "../../context/ToastContext";
import type { DestinoEntrada, LinhaPlanilha } from "../../types";
import type { CampoTrava } from "../../utils/permissoes";
import { campoTravado, ehResponsavel } from "../../utils/permissoes";
import { abrevCliente } from "../../utils/abrev";
import { destinoEhSobra, ehTomate, qtdDestino } from "../../utils/classificacao";
import {
  calcularRendimento,
  calcularSobra,
  destinoTemQuantidade,
  destinosVisiveis,
  classesFeitaTomate,
  extraDeFeita,
  qtdsPrecoDaFeita,
  resumoQtdFeita,
  statusQtdFeita,
} from "../../utils/destino";
import { ehTipoCaixaPadrao, nomesTipoCaixa, tipoCaixaDaEntrada } from "../../utils/caixas";
import { formatPreco, parsePreco } from "../../utils/format";
import { aoTeclarPreco } from "../../utils/precoTecla";
import { Autocomplete } from "../ui/Autocomplete";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ComparacaoMercadoriaModal } from "./ComparacaoMercadoriaModal";
import { DestinoChips } from "./DestinoChips";
import { DestinosModal } from "./DestinosModal";
import { ResumoCargaModal } from "./ResumoCargaModal";

const cellClass =
  "h-9 w-full rounded-md bg-transparent px-2 text-sm text-neutral-700 placeholder:text-neutral-300 outline-none transition focus:bg-brand-50/70 focus:ring-2 focus:ring-brand-300";

const LOTE_LINHAS = 8;
const MAX_LINHAS_DIA = 80;

interface PlanilhaDiariaProps {
  data: string;
  linhas: LinhaPlanilha[];
}

export function PlanilhaDiaria({ data, linhas }: PlanilhaDiariaProps) {
  const { entradas, addEntrada, updateEntrada, removeEntrada, garantirLinhasDoDia, entradaGravada, tiposCaixa, pedidos } = usePlanilha();
  const { produtos, fornecedores } = useData();
  const { usuario, travas, modoLivre, estaLiberado, pode, verColuna } = useAuth();
  const vis = {
    produtor: verColuna("produtor"),
    qtd: verColuna("qtd"),
    qtdFeita: verColuna("qtdFeita"),
    mercadoria: verColuna("mercadoria"),
    preco: verColuna("preco"),
    destino: verColuna("destino"),
  };
  const colSpanFolha = 1 + Object.values(vis).filter(Boolean).length;
  const { showInfo } = useToast();

  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [editandoFeitaId, setEditandoFeitaId] = useState<string | null>(null);
  const [editandoTipoId, setEditandoTipoId] = useState<string | null>(null);
  const [excluirId, setExcluirId] = useState<string | null>(null);
  const [pedido, setPedido] = useState<{ id: string; campos: CampoTrava[] } | null>(null);
  const [filtroProdutor, setFiltroProdutor] = useState("");
  const [filtroMercadoria, setFiltroMercadoria] = useState("");
  const [filtroCliente, setFiltroCliente] = useState("");
  const [compararAberto, setCompararAberto] = useState(false);
  const [resumoId, setResumoId] = useState<string | null>(null);
  const podeEditarFeita = ehResponsavel(usuario) || modoLivre;
  const podeMarcarPago = ehResponsavel(usuario) || modoLivre;
  const veResumo = verColuna("resumo");
  const sentinelaRef = useRef<HTMLDivElement>(null);
  const rolagemRef = useRef<HTMLDivElement>(null);

  const filtrando = Boolean(filtroProdutor.trim() || filtroMercadoria.trim() || filtroCliente.trim());

  useEffect(() => {
    setFiltroProdutor("");
    setFiltroMercadoria("");
    setFiltroCliente("");
    setEditandoFeitaId(null);
    setEditandoTipoId(null);
    setCompararAberto(false);
    setResumoId(null);
  }, [data]);

  const linhasVisiveis = useMemo(() => {
    if (!filtrando) return linhas;
    return linhas.filter((linha) => {
      const temDado = linha.produtor.trim() || linha.mercadoria.trim() || (linha.qtd ?? 0) > 0;
      if (!temDado) return false;
      if (!correspondeBusca(linha.produtor, filtroProdutor)) return false;
      if (!correspondeBusca(linha.mercadoria, filtroMercadoria)) return false;
      if (filtroCliente.trim()) {
        return destinosDaFolha(linha, data).some((destino) => correspondeCliente(destino, filtroCliente));
      }
      return true;
    });
  }, [linhas, filtroProdutor, filtroMercadoria, filtroCliente, filtrando, data]);

  useEffect(() => {
    const sentinela = sentinelaRef.current;
    if (!sentinela || filtrando) return;
    const observador = new IntersectionObserver(
      (entradasObs) => {
        if (!entradasObs[0]?.isIntersecting) return;
        if (linhas.length >= MAX_LINHAS_DIA) return;
        garantirLinhasDoDia(data, Math.min(linhas.length + LOTE_LINHAS, MAX_LINHAS_DIA));
      },
      { root: null, rootMargin: "240px" },
    );
    observador.observe(sentinela);
    return () => observador.disconnect();
  }, [data, linhas.length, garantirLinhasDoDia, filtrando]);

  const produtores = useMemo(
    () =>
      [...new Set(fornecedores.map((f) => f.nome.trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    [fornecedores],
  );

  function travado(id: string, campo: CampoTrava) {
    return campoTravado({
      usuario,
      travas,
      gravada: entradaGravada(id),
      campo,
      liberado: estaLiberado(id, campo),
      modoLivre,
    });
  }

  const mercadorias = useMemo(
    () =>
      [
        ...new Set(
          produtos
            .filter((item) => item.situacao === "ativo")
            .map((item) => item.nome.trim())
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [produtos],
  );

  const entradaModal = editandoId ? entradas.find((e) => e.id === editandoId) : undefined;

  return (
    <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3 sm:px-5">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-widest text-neutral-600">Operações</h3>
          <p className="mt-0.5 text-xs text-neutral-400">Digite na linha. O destino aparece em chips sozinho.</p>
        </div>
        <Button size="sm" variant="outline" icon={<Scale size={14} />} onClick={() => setCompararAberto(true)}>
          Comparar mercadorias
        </Button>
      </div>

      <div ref={rolagemRef} className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <table className="w-full min-w-[86rem] table-fixed border-collapse text-sm">
          <thead>
            <tr className="bg-neutral-50">
              {vis.produtor && <th className="w-[11.5rem] border-b border-neutral-200 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">Produtor</th>}
              {vis.qtd && <th className="w-[5.25rem] border-b border-neutral-200 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">Qtd</th>}
              {vis.qtdFeita && <th className="w-[16rem] whitespace-nowrap border-b border-neutral-200 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">Qtd feita</th>}
              {vis.mercadoria && <th className="w-[9rem] border-b border-neutral-200 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">Merc.</th>}
              {vis.preco && <th className="w-[15rem] border-b border-neutral-200 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">Preço</th>}
              {vis.destino && <th className="border-b border-neutral-200 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-neutral-400">Destino</th>}
              <th className="w-10 min-w-10 border-b border-neutral-200" />
            </tr>
            <tr className="bg-white">
              {vis.produtor && (
                <th className="border-b border-neutral-200 p-1 font-normal">
                  <CampoFiltro
                    value={filtroProdutor}
                    onChange={setFiltroProdutor}
                    placeholder="Pesquisar nome"
                  />
                </th>
              )}
              {vis.qtd && <th className="border-b border-neutral-200" />}
              {vis.qtdFeita && <th className="border-b border-neutral-200" />}
              {vis.mercadoria && (
                <th className="border-b border-neutral-200 p-1 font-normal">
                  <CampoFiltro
                    value={filtroMercadoria}
                    onChange={setFiltroMercadoria}
                    placeholder="Pesquisar mercadoria"
                  />
                </th>
              )}
              {vis.preco && <th className="border-b border-neutral-200" />}
              {vis.destino && (
                <th className="border-b border-neutral-200 p-1 font-normal">
                  <CampoFiltro
                    value={filtroCliente}
                    onChange={setFiltroCliente}
                    placeholder="Pesquisar cliente"
                  />
                </th>
              )}
              <th className="border-b border-neutral-200" />
            </tr>
          </thead>
          <tbody>
            {linhasVisiveis.map((linha) => {
              const resumo = resumoQtdFeita(linha);
              const qtdsPreco = qtdsPrecoDaFeita(linha);
              const destinosFolha = destinosDaFolha(linha, data);
              const destinosDia = destinosFolha.filter((destino) =>
                filtroCliente.trim() ? correspondeCliente(destino, filtroCliente) : true,
              );
              const destinosChip = destinosVisiveis(destinosDia, linha.feitaPerda);
              const status = statusQtdFeita(linha.qtd, resumo);
              const sobra = calcularSobra(linha.qtd, resumo);
              const reserva = destinosFolha
                .filter((destino) => destinoEhSobra(destino))
                .reduce((soma, destino) => soma + (qtdDestino(destino) ?? 0), 0);
              const rendeu = calcularRendimento(linha.qtd, resumo, reserva);
              const linhaPreenchida = Boolean(linha.produtor.trim() || linha.mercadoria.trim() || (linha.qtd ?? 0) > 0);
              const linhaPaga = podeMarcarPago && Boolean(linha.pago);
              return (
                <tr key={linha.id} className={`border-b-4 border-neutral-600 last:border-0${linhaPaga ? " bg-[#b7e6c8] dark:bg-[#1f5c38]" : ""}`}>
                  {vis.produtor && (
                  <td className="p-1 align-top">
                    <CampoTravado travado={travado(linha.id, "produtor")} onLiberar={() => setPedido({ id: linha.id, campos: ["produtor"] })}>
                      <Autocomplete
                        compact
                        tipoItem="fornecedor"
                        value={linha.produtor}
                        onChange={(produtor) => updateEntrada(linha.id, { produtor })}
                        sugestoes={produtores}
                        placeholder="Produtor"
                        disabled={travado(linha.id, "produtor")}
                      />
                    </CampoTravado>
                  </td>
                  )}
                  {vis.qtd && (
                  <td className="p-1 align-top">
                    <div className="leading-tight">
                      <CampoQtdVeio
                        qtd={linha.qtd}
                        travado={travado(linha.id, "qtd")}
                        onLiberar={() => setPedido({ id: linha.id, campos: ["qtd"] })}
                        onChange={(qtd) => updateEntrada(linha.id, { qtd })}
                      />
                        <CampoTipoCaixa
                          tipo={tipoCaixaDaEntrada(linha)}
                          tipos={nomesTipoCaixa(tiposCaixa)}
                          editando={editandoTipoId === linha.id}
                          disabled={travado(linha.id, "qtd")}
                          onEditar={() => setEditandoTipoId(linha.id)}
                          onPronto={() => setEditandoTipoId(null)}
                          onChange={(tipoCaixa) => {
                            updateEntrada(linha.id, { tipoCaixa });
                            setEditandoTipoId(null);
                          }}
                        />
                    </div>
                  </td>
                  )}
                  {vis.qtdFeita && (
                  <td className="p-1 align-top">
                    {podeEditarFeita && editandoFeitaId === linha.id ? (
                      <div className="leading-tight">
                        <div className="flex items-center gap-0.5">
                          {ehTomate(linha.mercadoria) ? (
                            <CampoQtdFeitaTomate
                              classes={classesFeitaTomate(linha)}
                              onChange={(campo, valor) => updateEntrada(linha.id, { [campo]: valor })}
                            />
                          ) : (
                            <CampoQtdFeita
                              boa={linha.feitaBoa ?? resumo.boa}
                              fraca={linha.feitaFraca ?? resumo.fraca}
                              perda={linha.feitaPerda ?? resumo.perda}
                              onChange={(boa, fraca) => {
                                const extra = extraDeFeita(linha.qtd, linha.destinos, boa, fraca);
                                updateEntrada(linha.id, {
                                  feitaBoa: boa,
                                  feitaFraca: fraca,
                                  rendimentoExtra: extra || undefined,
                                });
                              }}
                              onPerda={(feitaPerda) => updateEntrada(linha.id, { feitaPerda })}
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => setEditandoFeitaId(null)}
                            className="rounded-md p-1 text-success-600 hover:bg-success-50"
                            title="Pronto"
                          >
                            <Check size={14} />
                          </button>
                        </div>
                        {status === "parcial" && (
                          <p className="mt-0.5 text-xs font-medium text-danger-500">falta fazer {sobra}</p>
                        )}
                        {(status === "completo" || status === "excedente") && (
                          <SeloCompleto mostrarResumo={veResumo} onResumo={() => setResumoId(linha.id)} />
                        )}
                        {rendeu > 0 && (
                          <p className="text-xs font-medium text-brand-600">
                            rendeu {rendeu} {rendeu === 1 ? "caixa" : "caixas"}
                          </p>
                        )}
                      </div>
                    ) : status === "vazio" ? (
                      <div className="flex h-9 items-center gap-1">
                        <span className="text-neutral-300">—</span>
                        {podeEditarFeita && (
                          <button
                            type="button"
                            onClick={() => setEditandoFeitaId(linha.id)}
                            className="rounded-md p-1 text-neutral-400 hover:bg-brand-50 hover:text-brand-600"
                            title="Editar quantidade feita"
                          >
                            <Pencil size={12} />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="leading-tight">
                        <p className="font-semibold text-neutral-800">
                          {ehTomate(linha.mercadoria) ? (
                            <QtdFeitaTomate linha={linha} />
                          ) : (
                            <>
                              {resumo.boa}
                              {resumo.fraca > 0 && (
                                <span className="text-warning-600">
                                  {" + "}{resumo.fraca}
                                  <sup className="text-[10px]">fr</sup>
                                </span>
                              )}
                              {resumo.perda > 0 && (
                                <span className="text-danger-500"> + {resumo.perda} perda</span>
                              )}
                            </>
                          )}
                          {podeEditarFeita && (
                            <button
                              type="button"
                              onClick={() => setEditandoFeitaId(linha.id)}
                              className="ml-1 inline-flex align-text-top text-neutral-400 hover:text-brand-600"
                              title="Editar quantidade feita"
                            >
                              <Pencil size={12} />
                            </button>
                          )}
                        </p>
                        {status === "parcial" && (
                          <p className="mt-0.5 text-xs font-medium text-danger-500">falta fazer {sobra}</p>
                        )}
                        {(status === "completo" || status === "excedente") && (
                          <SeloCompleto mostrarResumo={veResumo} onResumo={() => setResumoId(linha.id)} />
                        )}
                        {rendeu > 0 && (
                          <p className="text-xs font-medium text-brand-600">
                            rendeu {rendeu} {rendeu === 1 ? "caixa" : "caixas"}
                          </p>
                        )}
                      </div>
                    )}
                  </td>
                  )}
                  {vis.mercadoria && (
                  <td className="p-1 align-top">
                    <CampoTravado travado={travado(linha.id, "mercadoria")} onLiberar={() => setPedido({ id: linha.id, campos: ["mercadoria"] })}>
                      <Autocomplete
                        compact
                        tipoItem="produto"
                        value={linha.mercadoria}
                        onChange={(mercadoria) => updateEntrada(linha.id, { mercadoria })}
                        sugestoes={mercadorias}
                        placeholder="Mercadoria"
                        disabled={travado(linha.id, "mercadoria")}
                      />
                    </CampoTravado>
                  </td>
                  )}
                  {vis.preco && (
                  <td className="p-1 align-top">
                    <div className="flex flex-wrap items-start gap-1">
                    {podeMarcarPago && (linhaPreenchida || linha.pago) && (
                      <button
                        type="button"
                        aria-pressed={Boolean(linha.pago)}
                        aria-label={linha.pago ? "Desmarcar pagamento" : "Marcar como pago"}
                        title={linha.pago ? "Este fornecedor já foi pago. Clique para desmarcar." : "Marcar que este fornecedor já foi pago"}
                        onClick={() => updateEntrada(linha.id, { pago: !linha.pago })}
                        className={
                          linha.pago
                            ? "mt-1 shrink-0 rounded-md bg-success-600 px-2 py-1 text-xs font-semibold text-white"
                            : "mt-1 shrink-0 rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-100"
                        }
                      >
                        Pago
                      </button>
                    )}
                    <CampoTravado travado={travado(linha.id, "preco")} onLiberar={() => setPedido({ id: linha.id, campos: ["preco"] })}>
                      <PrecosDaFeita
                        boa={qtdsPreco.boa}
                        aa={qtdsPreco.aa}
                        a={qtdsPreco.a}
                        fraca={qtdsPreco.fraca}
                        perda={qtdsPreco.perda}
                        preco={linha.preco}
                        precoAa={linha.precoAa}
                        precoA={linha.precoA}
                        precoFraco={linha.precoFraco}
                        precoPerda={linha.precoPerda}
                        onPreco={(preco) => updateEntrada(linha.id, { preco })}
                        onPrecoAa={(precoAa) => updateEntrada(linha.id, { precoAa })}
                        onPrecoA={(precoA) => updateEntrada(linha.id, { precoA })}
                        onPrecoFraco={(precoFraco) => updateEntrada(linha.id, { precoFraco })}
                        onPrecoPerda={(precoPerda) => updateEntrada(linha.id, { precoPerda })}
                      />
                    </CampoTravado>
                    </div>
                  </td>
                  )}
                  {vis.destino && (
                  <td className="min-w-0 px-1.5 py-1.5 align-top">
                    <div className="flex min-h-[36px] min-w-0 flex-wrap items-start gap-1">
                      <div
                        className="flex min-h-[36px] min-w-[8rem] flex-1 cursor-pointer flex-wrap items-center gap-1 rounded-lg p-1 transition hover:bg-neutral-50"
                        onClick={() => {
                          if (!pode("destinos")) return;
                          setEditandoId(linha.id);
                        }}
                        title={pode("destinos") ? "Clique para informar destinos" : "Sem acesso aos destinos"}
                      >
                        <DestinoChips destinos={destinosChip} />
                        {destinosChip.length === 0 && (
                          <span className="text-xs text-neutral-400">+ destino</span>
                        )}
                      </div>
                      <CampoObservacao
                        value={linha.observacao ?? ""}
                        onChange={(observacao) => updateEntrada(linha.id, { observacao })}
                      />
                    </div>
                  </td>
                  )}
                  <td className="p-1 text-center align-top">
                    <div className="flex items-start justify-end gap-1">
                      {!vis.destino && (
                        <CampoObservacao
                          value={linha.observacao ?? ""}
                          onChange={(observacao) => updateEntrada(linha.id, { observacao })}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const gravada = entradaGravada(linha.id);
                          if (gravada && !ehResponsavel(usuario) && !modoLivre) {
                            showInfo("Lançamento gravado: só o responsável apaga a linha.");
                            return;
                          }
                          setExcluirId(linha.id);
                        }}
                        className="rounded-lg p-1.5 text-neutral-300 hover:bg-danger-50 hover:text-danger-500"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtrando && linhasVisiveis.length === 0 && (
              <tr>
                <td colSpan={colSpanFolha} className="px-4 py-8 text-center text-sm text-neutral-400">
                  Nenhum lançamento com esse filtro.
                </td>
              </tr>
            )}
            <tr>
              <td colSpan={colSpanFolha} className="p-0">
                <div ref={sentinelaRef} className="h-px" aria-hidden />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <BarraArrasteFolha areaRef={rolagemRef} />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 px-4 py-3">
        <p className="text-xs text-neutral-400">
          {filtrando
            ? `${linhasVisiveis.length} ${linhasVisiveis.length === 1 ? "linha encontrada" : "linhas encontradas"}`
            : `${linhas.filter((l) => l.produtor || l.mercadoria || (l.qtd ?? 0) > 0).length} linhas com dados · role para baixo para mais linhas`}
        </p>
        <Button
          variant="outline"
          size="sm"
          icon={<Plus size={14} />}
          onClick={() => addEntrada({ data, produtor: "", mercadoria: "", qtd: 0, preco: null, precoFraco: null, precoAa: null, precoA: null, precoPerda: null, destinos: [] })}
        >
          Adicionar linha
        </Button>
      </div>

      <ResumoCargaModal
        open={veResumo && !!resumoId}
        data={data}
        linha={linhas.find((linha) => linha.id === resumoId) ?? null}
        onClose={() => setResumoId(null)}
      />

      <ComparacaoMercadoriaModal
        open={compararAberto}
        data={data}
        entradas={entradas}
        pedidos={pedidos}
        onClose={() => setCompararAberto(false)}
      />

      <DestinosModal
        key={editandoId ?? "fechado"}
        open={!!editandoId}
        onClose={() => setEditandoId(null)}
        entrada={entradaModal}
        dataDestino={data}
      />

      <ConfirmDialog
        open={!!excluirId}
        title="Remover linha"
        description="Deseja remover esta linha da folha?"
        confirmLabel="Remover"
        onConfirm={() => {
          if (excluirId) removeEntrada(excluirId);
          setExcluirId(null);
        }}
        onCancel={() => setExcluirId(null)}
      />

      <AutorizarModal
        open={!!pedido}
        entradaId={pedido?.id ?? ""}
        campos={pedido?.campos ?? ["qtd"]}
        onClose={() => setPedido(null)}
        onLiberou={() => setPedido(null)}
      />
    </div>
  );
}

function SeloCompleto({ onResumo, mostrarResumo }: { onResumo: () => void; mostrarResumo: boolean }) {
  return (
    <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-success-600">
      completo
      {mostrarResumo && (
        <button
          type="button"
          onClick={onResumo}
          className="inline-flex items-center gap-0.5 rounded border border-success-200 bg-success-50 px-1.5 py-0.5 text-[11px] font-semibold text-success-700 hover:bg-success-100"
          title="Ver a data e para quem foi esta carga"
        >
          <ClipboardList size={12} />
          resumo
        </button>
      )}
    </p>
  );
}

function semAcento(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function destinosDaFolha(linha: LinhaPlanilha, data: string): DestinoEntrada[] {
  return linha.destinos.filter(
    (destino) =>
      (destino.data || data) === data &&
      destino.origem !== "estoque" &&
      destinoTemQuantidade(destino),
  );
}

function correspondeBusca(texto: string, termo: string): boolean {
  const busca = semAcento(termo);
  if (!busca) return true;
  return semAcento(texto).includes(busca);
}

function correspondeCliente(destino: DestinoEntrada, termo: string): boolean {
  return correspondeBusca(destino.cliente, termo) || correspondeBusca(abrevCliente(destino.cliente), termo);
}

function CampoFiltro({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (valor: string) => void;
  placeholder: string;
}) {
  return (
    <label className="relative block">
      <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-400" size={13} />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 w-full rounded-md border border-neutral-200 bg-neutral-50 pl-7 pr-2 text-xs font-medium text-neutral-700 placeholder:font-normal placeholder:normal-case placeholder:text-neutral-400 outline-none transition focus:border-brand-400 focus:bg-white focus:ring-2 focus:ring-brand-200"
      />
    </label>
  );
}

function CampoQtdVeio({
  qtd,
  travado,
  onChange,
  onLiberar,
}: {
  qtd: number | null;
  travado: boolean;
  onChange: (qtd: number) => void;
  onLiberar: () => void;
}) {
  const [focado, setFocado] = useState(false);
  const [texto, setTexto] = useState("");
  const mostrado = focado ? texto : qtd && qtd > 0 ? String(qtd) : "";

  return (
    <CampoTravado travado={travado && !focado} onLiberar={onLiberar}>
      <input
        inputMode="numeric"
        className={cellClass}
        value={mostrado}
        placeholder="0"
        disabled={travado && !focado}
        onFocus={() => {
          setFocado(true);
          setTexto(qtd && qtd > 0 ? String(qtd) : "");
        }}
        onChange={(e) => {
          const digitos = e.target.value.replace(/\D/g, "");
          setTexto(digitos);
          onChange(digitos === "" ? 0 : Number(digitos));
        }}
        onBlur={() => setFocado(false)}
      />
    </CampoTravado>
  );
}

export function CampoObservacao({
  value,
  onChange,
  largo,
}: {
  value: string;
  onChange: (valor: string) => void;
  largo?: boolean;
}) {
  const preenchida = Boolean(value.trim());
  return (
    <input
      className={`h-9 shrink-0 rounded-md border px-1.5 text-xs font-medium outline-none placeholder:font-normal ${
        largo ? "w-[4.75rem]" : "w-[4.5rem]"
      } ${
        preenchida
          ? "border-amber-400 bg-amber-100 text-neutral-900"
          : "border-amber-300 bg-amber-50 text-neutral-800 placeholder:text-amber-800/55"
      } focus:border-amber-500 focus:bg-amber-100 focus:ring-2 focus:ring-amber-200`}
      placeholder="Obs"
      title="Observação desta carga"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
    />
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
    return (
      <div className="flex h-9 items-center">
        <span className="text-neutral-300">—</span>
      </div>
    );
  }
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1">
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
      className={`inline-flex h-9 shrink-0 flex-nowrap items-center gap-0.5 rounded-md px-1 focus-within:bg-brand-50/70 focus-within:ring-2 focus-within:ring-brand-300 ${tom}`}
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

function CampoTipoCaixa({
  tipo,
  tipos,
  editando,
  disabled,
  onEditar,
  onPronto,
  onChange,
}: {
  tipo: string;
  tipos: string[];
  editando: boolean;
  disabled: boolean;
  onEditar: () => void;
  onPronto: () => void;
  onChange: (tipo: string) => void;
}) {
  if (editando && !disabled) {
    return (
      <select
        autoFocus
        className="mt-0.5 h-[18px] w-full cursor-pointer rounded border border-brand-400 bg-brand-50 px-0.5 text-[9px] font-bold uppercase tracking-wide text-neutral-700 outline-none"
        value={tipo}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onPronto}
      >
        {tipos.map((nome) => (
          <option key={nome} value={nome}>
            {nome.toUpperCase()}
          </option>
        ))}
      </select>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onEditar}
      title="Apertar para escolher o tipo de caixa"
      className={`mt-0.5 inline-flex h-[18px] w-full items-center justify-between gap-px rounded border px-1 text-[9px] font-bold uppercase leading-none tracking-wide ${
        ehTipoCaixaPadrao(tipo)
          ? "border-neutral-300 bg-neutral-50 text-neutral-600"
          : "border-brand-300 bg-brand-50 text-brand-700"
      } hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-60`}
    >
      <span className="truncate">{tipo}</span>
      <ChevronDown size={9} className="shrink-0 opacity-70" />
    </button>
  );
}

function numeroParaTexto(valor: number | null): string {
  return valor == null ? "" : String(valor);
}

function textoParaQtd(texto: string): number | null {
  const limpo = texto.trim();
  if (limpo === "") return 0;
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
  onChange,
  onPerda,
}: {
  boa: number | null;
  fraca: number | null;
  perda: number | null;
  onChange: (boa: number | null, fraca: number | null) => void;
  onPerda: (perda: number) => void;
}) {
  const [textoBoa, setTextoBoa] = useState(() => numeroParaTexto(boa));
  const [textoFraca, setTextoFraca] = useState(() => numeroParaTexto(fraca));
  const [textoPerda, setTextoPerda] = useState(() => numeroParaTexto(perda));
  const [foco, setFoco] = useState<"boa" | "fraca" | "perda" | null>(null);

  useEffect(() => {
    if (foco !== "boa") setTextoBoa(numeroParaTexto(boa));
  }, [boa, foco]);

  useEffect(() => {
    if (foco !== "fraca") setTextoFraca(numeroParaTexto(fraca));
  }, [fraca, foco]);

  useEffect(() => {
    if (foco !== "perda") setTextoPerda(numeroParaTexto(perda));
  }, [perda, foco]);

  function gravar(proximaBoa: string, proximaFraca: string) {
    const nBoa = textoParaQtd(proximaBoa);
    const nFraca = textoParaQtd(proximaFraca);
    if (nBoa == null || nFraca == null) return;
    onChange(nBoa, nFraca);
  }

  const campo =
    "h-9 w-[3.25rem] shrink-0 rounded-md bg-transparent px-1.5 text-sm tabular-nums text-neutral-700 placeholder:text-neutral-300 outline-none transition focus:bg-brand-50/70 focus:ring-2 focus:ring-brand-300";
  return (
    <div className="flex flex-nowrap items-center gap-0.5 whitespace-nowrap">
      <input
        inputMode="numeric"
        className={campo}
        value={textoBoa}
        placeholder="0"
        title="Feito bom"
        onFocus={() => setFoco("boa")}
        onChange={(e) => {
          const valor = soQtdDigitada(e.target.value);
          setTextoBoa(valor);
          gravar(valor, textoFraca);
        }}
        onBlur={() => setFoco(null)}
      />
      <span className="text-neutral-300">+</span>
      <label className="flex items-center gap-0.5">
        <input
          inputMode="numeric"
          className={campo}
          value={textoFraca}
          placeholder="0"
          title="Feito fraco"
          onFocus={() => setFoco("fraca")}
          onChange={(e) => {
            const valor = soQtdDigitada(e.target.value);
            setTextoFraca(valor);
            gravar(textoBoa, valor);
          }}
          onBlur={() => setFoco(null)}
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
            setTextoPerda(valor);
            onPerda(textoParaQtd(valor) ?? 0);
          }}
          onBlur={() => setFoco(null)}
        />
        <span className="shrink-0 text-[10px] font-extrabold uppercase text-danger-600">pd</span>
      </label>
    </div>
  );
}

function CampoQtdFeitaTomate({
  classes,
  onChange,
}: {
  classes: { bom: number; aa: number; a: number; fr: number; perda: number };
  onChange: (campo: "feitaBoa" | "feitaAa" | "feitaA" | "feitaFraca" | "feitaPerda", valor: number) => void;
}) {
  const [textoBom, setTextoBom] = useState(numeroParaTexto(classes.bom));
  const [textoAa, setTextoAa] = useState(numeroParaTexto(classes.aa));
  const [textoA, setTextoA] = useState(numeroParaTexto(classes.a));
  const [textoFr, setTextoFr] = useState(numeroParaTexto(classes.fr));
  const [textoPerda, setTextoPerda] = useState(numeroParaTexto(classes.perda));
  const campo = "h-9 w-11 rounded-lg border border-neutral-300 bg-white text-center text-sm font-semibold tabular-nums focus:border-brand-500 focus:outline-none";
  const gravar = (campoNome: "feitaBoa" | "feitaAa" | "feitaA" | "feitaFraca" | "feitaPerda", texto: string) => {
    onChange(campoNome, textoParaQtd(texto) ?? 0);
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
          setTextoBom(valor);
          gravar("feitaBoa", valor);
        }}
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
            setTextoAa(valor);
            gravar("feitaAa", valor);
          }}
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
            setTextoA(valor);
            gravar("feitaA", valor);
          }}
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
            setTextoFr(valor);
            gravar("feitaFraca", valor);
          }}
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
            setTextoPerda(valor);
            gravar("feitaPerda", valor);
          }}
        />
        <span className="text-[10px] font-extrabold uppercase text-danger-600">pd</span>
      </label>
    </div>
  );
}

function QtdFeitaTomate({ linha }: { linha: LinhaPlanilha }) {
  const feita = classesFeitaTomate(linha);
  const partes: { n: number; sup?: string; classe?: string }[] = [];
  if (feita.bom > 0) partes.push({ n: feita.bom });
  if (feita.aa > 0) partes.push({ n: feita.aa, sup: "aa", classe: "text-brand-700" });
  if (feita.a > 0) partes.push({ n: feita.a, sup: "a", classe: "text-success-700" });
  if (feita.fr > 0) partes.push({ n: feita.fr, sup: "fr", classe: "text-warning-600" });

  if (partes.length === 0 && feita.perda === 0) return <span className="text-neutral-300">—</span>;

  return (
    <>
      {partes.map((parte, i) => (
        <span key={`${parte.sup ?? "bom"}-${i}`} className={parte.classe}>
          {i > 0 ? " + " : ""}
          {parte.n}
          {parte.sup ? <sup className="text-[10px] font-extrabold">{parte.sup}</sup> : null}
        </span>
      ))}
      {feita.perda > 0 && (
        <span className="text-danger-500">
          {partes.length > 0 ? " + " : ""}
          {feita.perda} perda
        </span>
      )}
    </>
  );
}

function BarraArrasteFolha({ areaRef }: { areaRef: RefObject<HTMLDivElement | null> }) {
  const trilhaRef = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState({ esquerda: 0, largura: 0, rolagem: 0, max: 0, conteudo: 0 });

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    let quadro = 0;
    const medir = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const caixa = area.getBoundingClientRect();
        setMedida({
          esquerda: caixa.left,
          largura: caixa.width,
          rolagem: area.scrollLeft,
          max: Math.max(0, area.scrollWidth - area.clientWidth),
          conteudo: area.scrollWidth,
        });
      });
    };
    medir();
    area.addEventListener("scroll", medir, { passive: true });
    const obs = new ResizeObserver(medir);
    obs.observe(area);
    const tabela = area.querySelector("table");
    if (tabela) obs.observe(tabela);
    window.addEventListener("resize", medir);
    return () => {
      cancelAnimationFrame(quadro);
      area.removeEventListener("scroll", medir);
      obs.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, [areaRef]);

  if (medida.max < 2 || medida.largura < 80 || typeof document === "undefined") return null;

  const polegar = Math.max(72, (medida.largura / medida.conteudo) * medida.largura);
  const folga = Math.max(0, medida.largura - polegar);
  const x = folga === 0 ? 0 : (medida.rolagem / medida.max) * folga;

  function rolarPeloPonto(clientX: number) {
    const area = areaRef.current;
    const trilha = trilhaRef.current;
    if (!area || !trilha) return;
    const rect = trilha.getBoundingClientRect();
    const larguraPolegar = Math.max(72, (rect.width / area.scrollWidth) * rect.width);
    const folgaAtual = rect.width - larguraPolegar;
    if (folgaAtual <= 0) return;
    const proporcao = Math.min(1, Math.max(0, (clientX - rect.left - larguraPolegar / 2) / folgaAtual));
    area.scrollLeft = proporcao * (area.scrollWidth - area.clientWidth);
  }

  return createPortal(
    <div
      className="print:hidden fixed bottom-0 z-30 border-t border-neutral-300 bg-neutral-100 px-2 py-1 shadow-[0_-1px_4px_rgba(0,0,0,0.06)]"
      style={{ left: medida.esquerda, width: medida.largura }}
    >
      <div
        ref={trilhaRef}
        className="relative h-2 cursor-pointer rounded-full bg-neutral-300"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).dataset.polegar != null) return;
          rolarPeloPonto(e.clientX);
        }}
      >
        <div
          data-polegar=""
          role="scrollbar"
          aria-orientation="horizontal"
          aria-label="Arrastar a folha para o lado"
          aria-valuemin={0}
          aria-valuemax={Math.round(medida.max)}
          aria-valuenow={Math.round(medida.rolagem)}
          className="absolute top-0 h-2 cursor-grab rounded-full bg-neutral-600 hover:bg-neutral-700 active:cursor-grabbing"
          style={{ width: polegar, transform: `translateX(${x}px)` }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const area = areaRef.current;
            const trilha = trilhaRef.current;
            if (!area || !trilha) return;
            const inicioX = e.clientX;
            const inicioRolagem = area.scrollLeft;
            const alvo = e.currentTarget;
            alvo.setPointerCapture(e.pointerId);
            const mover = (ev: PointerEvent) => {
              const larguraPolegar = alvo.getBoundingClientRect().width;
              const folgaAtual = trilha.clientWidth - larguraPolegar;
              const maxAtual = area.scrollWidth - area.clientWidth;
              if (folgaAtual <= 0) return;
              area.scrollLeft = inicioRolagem + ((ev.clientX - inicioX) / folgaAtual) * maxAtual;
            };
            const soltar = () => {
              alvo.removeEventListener("pointermove", mover);
              alvo.removeEventListener("pointerup", soltar);
              alvo.removeEventListener("pointercancel", soltar);
            };
            alvo.addEventListener("pointermove", mover);
            alvo.addEventListener("pointerup", soltar);
            alvo.addEventListener("pointercancel", soltar);
          }}
        />
      </div>
    </div>,
    document.body,
  );
}
