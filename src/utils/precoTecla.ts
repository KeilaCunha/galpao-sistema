const SELETOR = "input[data-nav-preco]";

type DirecaoPreco = "cima" | "baixo" | "esq" | "dir";

type TeclaPreco = {
  key: string;
  shiftKey: boolean;
  preventDefault: () => void;
  currentTarget: HTMLInputElement;
};

/** Seta e Enter andam entre os preços da folha: lado, baixo e cima. */
export function aoTeclarPreco(evento: TeclaPreco) {
  const tecla = evento.key;
  const direcao: DirecaoPreco | null =
    tecla === "ArrowUp" ? "cima" : tecla === "ArrowDown" || tecla === "Enter" ? "baixo" : tecla === "ArrowLeft" ? "esq" : tecla === "ArrowRight" ? "dir" : null;
  if (!direcao || (tecla === "Enter" && evento.shiftKey)) return;
  evento.preventDefault();
  navegarPreco(evento.currentTarget, direcao);
}

function navegarPreco(atual: HTMLInputElement, direcao: DirecaoPreco) {
  const linha = atual.closest("tr");
  if (!linha) return;
  const daLinha = Array.from(linha.querySelectorAll<HTMLInputElement>(SELETOR));
  const coluna = daLinha.indexOf(atual);
  if (coluna < 0) return;

  if (direcao === "esq" || direcao === "dir") {
    const vizinho = daLinha[coluna + (direcao === "dir" ? 1 : -1)];
    if (vizinho) focar(vizinho);
    return;
  }

  const corpo = linha.closest("tbody");
  if (!corpo) return;
  const linhas = Array.from(corpo.querySelectorAll("tr")).filter((tr) => tr.querySelector(SELETOR));
  const indice = linhas.indexOf(linha);
  if (indice < 0) return;
  const destino = linhas[indice + (direcao === "baixo" ? 1 : -1)];
  if (!destino) return;
  const precos = Array.from(destino.querySelectorAll<HTMLInputElement>(SELETOR));
  const alvo = precos[Math.min(coluna, precos.length - 1)];
  if (alvo && alvo !== atual) focar(alvo);
}

function focar(input: HTMLInputElement) {
  input.focus();
  input.select();
}
