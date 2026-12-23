import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as TeclaReact, type ReactNode } from "react";
import { formatDate, toISODate } from "../../utils/format";

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

function partes(iso: string) {
  const [ano, mes, dia] = iso.split("-").map(Number);
  return { ano: ano || 2026, mes: (mes || 1) - 1, dia: dia || 1 };
}

type ParteData = "dia" | "mes" | "ano";

const FAIXA: Record<ParteData, [number, number]> = {
  dia: [0, 2],
  mes: [3, 5],
  ano: [6, 10],
};

function parseDataBr(valor: string): string | null {
  const match = valor.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const dia = match[1].padStart(2, "0");
  const mes = match[2].padStart(2, "0");
  const ano = match[3];
  const iso = `${ano}-${mes}-${dia}`;
  const data = new Date(Number(ano), Number(mes) - 1, Number(dia));
  return toISODate(data) === iso ? iso : null;
}

function textoComDigitos(iso: string, parte: ParteData, digitos: string): string {
  const [dia, mes, ano] = formatDate(iso).split("/");
  const slot = (max: number) => digitos.padEnd(max, " ").slice(0, max);
  if (parte === "dia") return `${slot(2)}/${mes}/${ano}`;
  if (parte === "mes") return `${dia}/${slot(2)}/${ano}`;
  return `${dia}/${mes}/${slot(4)}`;
}

export function DatePicker({
  label,
  value,
  onChange,
  onEnter,
  campoNav,
  children,
}: {
  label?: string;
  value: string;
  onChange: (iso: string) => void;
  onEnter?: () => void;
  campoNav?: string;
  children?: ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState(() => formatDate(value));
  const [visao, setVisao] = useState(() => partes(value));
  const [parte, setParte] = useState<ParteData>("dia");
  const caixa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const parteRef = useRef<ParteData>("dia");
  const digitosRef = useRef("");
  const acabouDeFocar = useRef(false);
  const hoje = toISODate();

  useEffect(() => {
    if (digitosRef.current) return;
    setTexto(formatDate(value));
  }, [value]);

  useEffect(() => {
    const el = campo.current;
    if (!el || document.activeElement !== el) return;
    const [ini, fim] = FAIXA[parte];
    const marcarFaixa = () => {
      if (document.activeElement !== el) return;
      el.setSelectionRange(ini, fim);
    };
    marcarFaixa();
    const quadro = requestAnimationFrame(marcarFaixa);
    return () => cancelAnimationFrame(quadro);
  }, [texto, parte]);

  useEffect(() => {
    if (aberto) setVisao(partes(value));
  }, [aberto, value]);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (evento: MouseEvent) => {
      if (!caixa.current?.contains(evento.target as Node)) setAberto(false);
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAberto(false);
    };
    document.addEventListener("mousedown", fechar);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fechar);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto]);

  const primeiro = new Date(visao.ano, visao.mes, 1).getDay();
  const diasNoMes = new Date(visao.ano, visao.mes + 1, 0).getDate();

  function escolher(dia: number) {
    onChange(toISODate(new Date(visao.ano, visao.mes, dia)));
    setAberto(false);
  }

  function mudarMes(delta: number) {
    const proxima = new Date(visao.ano, visao.mes + delta, 1);
    setVisao({ ano: proxima.getFullYear(), mes: proxima.getMonth(), dia: 1 });
  }

  function mudarAno(delta: number) {
    setVisao((atual) => ({ ...atual, ano: atual.ano + delta }));
  }

  function marcar(proxima: ParteData) {
    parteRef.current = proxima;
    digitosRef.current = "";
    setParte(proxima);
    setTexto(formatDate(value));
    const el = campo.current;
    const [ini, fim] = FAIXA[proxima];
    const aplicar = () => {
      if (!el || document.activeElement !== el) return;
      el.setSelectionRange(ini, fim);
    };
    aplicar();
    requestAnimationFrame(aplicar);
  }

  function digitar(digito: string) {
    const atual = parteRef.current;
    const max = atual === "ano" ? 4 : 2;
    if (digitosRef.current.length >= max) return;
    const buffer = digitosRef.current + digito;
    const p = partes(value);
    const primeiro = Number(buffer[0]);
    const fechou =
      atual === "ano"
        ? buffer.length === 4
        : buffer.length === 2 || (buffer.length === 1 && primeiro > (atual === "dia" ? 3 : 1));

    if (!fechou) {
      digitosRef.current = buffer;
      setTexto(textoComDigitos(value, atual, buffer));
      return;
    }

    let dia = p.dia;
    let mes = p.mes;
    let ano = p.ano;
    const n = Number(buffer);
    if (atual === "dia") dia = Math.min(31, Math.max(1, n));
    if (atual === "mes") mes = Math.min(12, Math.max(1, n)) - 1;
    if (atual === "ano" && (n < 1900 || n > 2100)) {
      digitosRef.current = "";
      setTexto(formatDate(value));
      return;
    }
    if (atual === "ano") ano = n;
    dia = Math.min(dia, new Date(ano, mes + 1, 0).getDate());
    const iso = toISODate(new Date(ano, mes, dia));
    digitosRef.current = "";
    setTexto(formatDate(iso));
    onChange(iso);
    const ordem: ParteData[] = ["dia", "mes", "ano"];
    const proxima = ordem[Math.min(ordem.indexOf(atual) + 1, 2)];
    parteRef.current = proxima;
    setParte(proxima);
  }

  function confirmarDigitacao() {
    const buffer = digitosRef.current;
    if (!buffer) return;
    const atual = parteRef.current;
    const p = partes(value);
    let dia = p.dia;
    let mes = p.mes;
    let ano = p.ano;
    const n = Number(buffer);
    if (atual === "dia") dia = Math.min(31, Math.max(1, n));
    else if (atual === "mes") mes = Math.min(12, Math.max(1, n)) - 1;
    else if (buffer.length < 4 || n < 1900 || n > 2100) {
      digitosRef.current = "";
      setTexto(formatDate(value));
      return;
    } else ano = n;
    dia = Math.min(dia, new Date(ano, mes + 1, 0).getDate());
    const iso = toISODate(new Date(ano, mes, dia));
    digitosRef.current = "";
    setTexto(formatDate(iso));
    onChange(iso);
  }

  function aoTeclar(evento: TeclaReact<HTMLInputElement>) {
    const ordem: ParteData[] = ["dia", "mes", "ano"];
    const indice = ordem.indexOf(parteRef.current);
    if (evento.key === "ArrowRight" || evento.key === "/" || evento.key === ".") {
      evento.preventDefault();
      marcar(ordem[Math.min(indice + 1, 2)]);
      return;
    }
    if (evento.key === "ArrowLeft") {
      evento.preventDefault();
      marcar(ordem[Math.max(indice - 1, 0)]);
      return;
    }
    if (evento.key === "Backspace") {
      evento.preventDefault();
      if (digitosRef.current) {
        digitosRef.current = digitosRef.current.slice(0, -1);
        setTexto(
          digitosRef.current
            ? textoComDigitos(value, parteRef.current, digitosRef.current)
            : formatDate(value),
        );
      } else if (indice > 0) {
        marcar(ordem[indice - 1]);
      }
      return;
    }
    if (evento.key === "ArrowUp" || evento.key === "ArrowDown") {
      evento.preventDefault();
      const delta = evento.key === "ArrowUp" ? 1 : -1;
      const p = partes(value);
      const data = new Date(
        p.ano + (parteRef.current === "ano" ? delta : 0),
        p.mes + (parteRef.current === "mes" ? delta : 0),
        p.dia + (parteRef.current === "dia" ? delta : 0),
      );
      digitosRef.current = "";
      const iso = toISODate(data);
      setTexto(formatDate(iso));
      onChange(iso);
      return;
    }
    if (/^\d$/.test(evento.key)) {
      evento.preventDefault();
      digitar(evento.key);
      return;
    }
    if (evento.key === "Enter" && onEnter) {
      evento.preventDefault();
      confirmarDigitacao();
      setAberto(false);
      onEnter();
      return;
    }
    if (evento.key.length === 1 && !evento.ctrlKey && !evento.metaKey) evento.preventDefault();
  }

  return (
    <div ref={caixa} className="relative">
      {label && (
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-400">{label}</p>
      )}
      {children ? (
        <button
          type="button"
          onClick={() => setAberto((v) => !v)}
          className="min-w-[190px] rounded-lg px-2 py-1 text-center hover:bg-neutral-50"
        >
          {children}
        </button>
      ) : (
        <div className="flex h-10 w-[10.5rem] items-center rounded-lg border border-neutral-200 bg-white focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-100">
          <input
            ref={campo}
            className="h-full min-w-0 flex-1 overflow-hidden bg-transparent px-3 text-sm tabular-nums tracking-wide text-neutral-700 outline-none selection:bg-blue-500 selection:text-white"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            placeholder="01/11/2026"
            value={texto}
            data-nav-data={campoNav}
            onKeyDown={aoTeclar}
            onChange={() => {}}
            onPaste={(evento) => {
              evento.preventDefault();
              const parsed = parseDataBr(evento.clipboardData.getData("text"));
              if (!parsed) return;
              digitosRef.current = "";
              setTexto(formatDate(parsed));
              onChange(parsed);
            }}
            onMouseDown={(evento) => {
              if (document.activeElement === evento.currentTarget) return;
              evento.preventDefault();
              acabouDeFocar.current = true;
              evento.currentTarget.focus();
              marcar("dia");
            }}
            onFocus={() => {
              setAberto(false);
              acabouDeFocar.current = true;
              marcar("dia");
            }}
            onMouseUp={(evento) => {
              if (acabouDeFocar.current) {
                acabouDeFocar.current = false;
                marcar("dia");
                return;
              }
              const caixaEl = evento.currentTarget.getBoundingClientRect();
              const estilo = getComputedStyle(evento.currentTarget);
              const recuo = Number.parseFloat(estilo.paddingLeft) || 0;
              const largura =
                evento.currentTarget.clientWidth -
                recuo -
                (Number.parseFloat(estilo.paddingRight) || 0);
              const x = evento.clientX - caixaEl.left - recuo;
              const indice = largura > 0 ? Math.round((x / largura) * 10) : 0;
              marcar(indice <= 2 ? "dia" : indice <= 5 ? "mes" : "ano");
            }}
            onBlur={() => {
              digitosRef.current = "";
              setTexto(formatDate(value));
            }}
          />
          <button
            type="button"
            onClick={() => setAberto((v) => !v)}
            className="grid h-full w-9 place-items-center text-neutral-400 hover:text-brand-700"
            aria-label="Abrir calendário"
          >
            <CalendarDays size={16} />
          </button>
        </div>
      )}

      {aberto && (
        <div className={`absolute z-30 mt-2 w-[17.5rem] rounded-2xl border border-neutral-200 bg-white p-3 shadow-xl ${children ? "left-1/2 -translate-x-1/2" : "left-0"}`}>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex">
              <button
                type="button"
                onClick={() => mudarAno(-1)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                aria-label="Ano anterior"
              >
                <ChevronsLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => mudarMes(-1)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                aria-label="Mês anterior"
              >
                <ChevronLeft size={18} />
              </button>
            </div>
            <p className="text-sm font-semibold capitalize text-neutral-800">
              {MESES[visao.mes]} {visao.ano}
            </p>
            <div className="flex">
              <button
                type="button"
                onClick={() => mudarMes(1)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                aria-label="Próximo mês"
              >
                <ChevronRight size={18} />
              </button>
              <button
                type="button"
                onClick={() => mudarAno(1)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                aria-label="Próximo ano"
              >
                <ChevronsRight size={18} />
              </button>
            </div>
          </div>

          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-semibold text-neutral-400">
            {SEMANA.map((dia, i) => (
              <span key={`${dia}-${i}`} className="py-1">
                {dia}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 text-center text-sm">
            {Array.from({ length: primeiro }, (_, i) => (
              <span key={`vazio-${i}`} />
            ))}
            {Array.from({ length: diasNoMes }, (_, i) => {
              const dia = i + 1;
              const iso = toISODate(new Date(visao.ano, visao.mes, dia));
              const selecionado = iso === value;
              const ehHoje = iso === hoje;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => escolher(dia)}
                  className={`mx-auto my-0.5 flex h-8 w-8 items-center justify-center rounded-full ${
                    selecionado
                      ? "bg-brand-600 font-semibold text-white"
                      : ehHoje
                        ? "font-semibold text-brand-700 ring-1 ring-brand-300"
                        : "text-neutral-700 hover:bg-brand-50"
                  }`}
                >
                  {dia}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              onChange(hoje);
              setAberto(false);
            }}
            className="mt-2 w-full rounded-lg py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
          >
            Hoje
          </button>
        </div>
      )}
    </div>
  );
}
