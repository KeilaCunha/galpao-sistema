CREATE TABLE IF NOT EXISTS fornecedores (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  documento TEXT NOT NULL DEFAULT '',
  telefone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  cidade TEXT NOT NULL DEFAULT '',
  endereco TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS produtos (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  classificacao_id TEXT,
  unidade TEXT NOT NULL DEFAULT 'caixa',
  estoque_atual NUMERIC NOT NULL DEFAULT 0,
  estoque_minimo NUMERIC NOT NULL DEFAULT 0,
  descricao TEXT NOT NULL DEFAULT '',
  situacao TEXT NOT NULL DEFAULT 'ativo',
  tipos TEXT[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  documento TEXT NOT NULL DEFAULT '',
  telefone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  cidade TEXT NOT NULL DEFAULT '',
  endereco TEXT NOT NULL DEFAULT '',
  observacoes TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS entradas (
  id TEXT PRIMARY KEY,
  data DATE NOT NULL,
  produtor TEXT NOT NULL DEFAULT '',
  mercadoria TEXT NOT NULL DEFAULT '',
  qtd NUMERIC NOT NULL DEFAULT 0,
  preco NUMERIC,
  preco_fraco NUMERIC,
  preco_aa NUMERIC,
  preco_a NUMERIC,
  preco_perda NUMERIC,
  rendimento_extra NUMERIC,
  observacao TEXT NOT NULL DEFAULT '',
  feita_boa NUMERIC,
  feita_aa NUMERIC,
  feita_a NUMERIC,
  feita_fraca NUMERIC,
  feita_perda NUMERIC,
  pago BOOLEAN NOT NULL DEFAULT FALSE,
  tipo_caixa TEXT NOT NULL DEFAULT '',
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE entradas ADD COLUMN IF NOT EXISTS observacao TEXT NOT NULL DEFAULT '';
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS feita_boa NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS feita_fraca NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS feita_aa NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS feita_a NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS feita_perda NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS tipo_caixa TEXT NOT NULL DEFAULT '';
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS preco_perda NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS preco_aa NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS preco_a NUMERIC;
ALTER TABLE entradas ADD COLUMN IF NOT EXISTS pago BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS destinos (
  id TEXT PRIMARY KEY,
  entrada_id TEXT NOT NULL REFERENCES entradas(id) ON DELETE CASCADE,
  cliente TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT '',
  data DATE,
  origem TEXT NOT NULL DEFAULT 'folha',
  boa NUMERIC,
  fraca NUMERIC,
  perda NUMERIC,
  motivo TEXT,
  saida_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_entradas_data ON entradas(data);
CREATE INDEX IF NOT EXISTS idx_destinos_entrada ON destinos(entrada_id);

CREATE TABLE IF NOT EXISTS pedidos (
  id TEXT PRIMARY KEY,
  data DATE NOT NULL,
  cliente TEXT NOT NULL DEFAULT '',
  mercadoria TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'BOM',
  qtd NUMERIC NOT NULL DEFAULT 0,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pedidos_data ON pedidos(data);

CREATE TABLE IF NOT EXISTS anotacoes (
  id TEXT PRIMARY KEY,
  fornecedor_id TEXT NOT NULL DEFAULT '',
  produto_id TEXT NOT NULL DEFAULT '',
  quantidade NUMERIC NOT NULL DEFAULT 0,
  unidade TEXT NOT NULL DEFAULT 'caixa',
  data DATE NOT NULL,
  observacao TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_anotacoes_data ON anotacoes(data DESC);

CREATE TABLE IF NOT EXISTS classificacoes (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  descricao TEXT NOT NULL DEFAULT '',
  situacao TEXT NOT NULL DEFAULT 'ativo'
);
ALTER TABLE classificacoes ADD COLUMN IF NOT EXISTS situacao TEXT NOT NULL DEFAULT 'ativo';

CREATE TABLE IF NOT EXISTS previsoes (
  id TEXT PRIMARY KEY,
  data DATE NOT NULL,
  mercadoria TEXT NOT NULL DEFAULT '',
  qtd NUMERIC NOT NULL DEFAULT 0,
  fornecedor TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_previsoes_data ON previsoes(data);

CREATE TABLE IF NOT EXISTS caixas (
  id TEXT PRIMARY KEY,
  data DATE NOT NULL,
  fornecedor TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT '',
  veio NUMERIC NOT NULL DEFAULT 0,
  pegou NUMERIC NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_caixas_data ON caixas(data);

CREATE TABLE IF NOT EXISTS tipos_caixa (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sync_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  versao BIGINT NOT NULL DEFAULT 0
);
INSERT INTO sync_meta (id, versao) VALUES (1, 0) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS copias_seguranca (
  id TEXT PRIMARY KEY,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_copias_criado ON copias_seguranca (criado_em DESC);

CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  papel TEXT NOT NULL DEFAULT 'operador',
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  permissoes JSONB NOT NULL DEFAULT '{}'::jsonb,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TIMESTAMPTZ NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessoes_usuario ON sessoes(usuario_id);

CREATE TABLE IF NOT EXISTS config_sistema (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  travas JSONB NOT NULL DEFAULT '{"qtd":true,"produtor":false,"mercadoria":false,"preco":false,"destinos":false}'::jsonb
);
INSERT INTO config_sistema (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS autorizacoes (
  token TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  entrada_id TEXT,
  campos TEXT[] NOT NULL DEFAULT '{}',
  expira_em TIMESTAMPTZ NOT NULL,
  usado BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auditoria (
  id TEXT PRIMARY KEY,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  usuario_id TEXT,
  usuario_nome TEXT NOT NULL DEFAULT '',
  autorizado_por_id TEXT,
  autorizado_por_nome TEXT,
  acao TEXT NOT NULL,
  alvo TEXT,
  detalhe JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_auditoria_criado ON auditoria (criado_em DESC);

CREATE TABLE IF NOT EXISTS fiscal_emitente (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cnpj TEXT NOT NULL DEFAULT '',
  ie TEXT NOT NULL DEFAULT '',
  razao_social TEXT NOT NULL DEFAULT '',
  nome_fantasia TEXT NOT NULL DEFAULT '',
  regime TEXT NOT NULL DEFAULT '1',
  serie INTEGER NOT NULL DEFAULT 1,
  ultimo_numero INTEGER NOT NULL DEFAULT 0,
  logradouro TEXT NOT NULL DEFAULT '',
  numero TEXT NOT NULL DEFAULT '',
  bairro TEXT NOT NULL DEFAULT '',
  municipio TEXT NOT NULL DEFAULT '',
  codigo_municipio TEXT NOT NULL DEFAULT '',
  uf TEXT NOT NULL DEFAULT 'RJ',
  cep TEXT NOT NULL DEFAULT '',
  fone TEXT NOT NULL DEFAULT '',
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_produto (
  mercadoria TEXT PRIMARY KEY,
  ncm TEXT NOT NULL DEFAULT '',
  cfop TEXT NOT NULL DEFAULT '5102',
  cest TEXT NOT NULL DEFAULT '',
  origem TEXT NOT NULL DEFAULT '0',
  csosn TEXT NOT NULL DEFAULT '102',
  cst_pis TEXT NOT NULL DEFAULT '07',
  cst_cofins TEXT NOT NULL DEFAULT '07',
  cst_ibs TEXT NOT NULL DEFAULT '000',
  c_class_trib TEXT NOT NULL DEFAULT '000001',
  aliq_ibs_uf NUMERIC NOT NULL DEFAULT 0.1,
  aliq_ibs_mun NUMERIC NOT NULL DEFAULT 0,
  aliq_cbs NUMERIC NOT NULL DEFAULT 0.9
);

CREATE TABLE IF NOT EXISTS fiscal_destinatario (
  cliente_nome TEXT PRIMARY KEY,
  documento TEXT NOT NULL DEFAULT '',
  logradouro TEXT NOT NULL DEFAULT '',
  numero TEXT NOT NULL DEFAULT '',
  bairro TEXT NOT NULL DEFAULT '',
  municipio TEXT NOT NULL DEFAULT '',
  codigo_municipio TEXT NOT NULL DEFAULT '',
  uf TEXT NOT NULL DEFAULT 'RJ',
  cep TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS fiscal_notas (
  id TEXT PRIMARY KEY,
  chave TEXT NOT NULL DEFAULT '',
  numero INTEGER,
  serie INTEGER NOT NULL DEFAULT 1,
  data DATE,
  cliente_nome TEXT NOT NULL DEFAULT '',
  cliente_documento TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'rascunho',
  cstat TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT '',
  xml_enviado TEXT NOT NULL DEFAULT '',
  xml_proc TEXT NOT NULL DEFAULT '',
  danfe_base64 TEXT NOT NULL DEFAULT '',
  valor_total NUMERIC NOT NULL DEFAULT 0,
  n_prot TEXT NOT NULL DEFAULT '',
  dh_emi TEXT NOT NULL DEFAULT '',
  datas TEXT NOT NULL DEFAULT '',
  pago BOOLEAN NOT NULL DEFAULT FALSE,
  pago_em TIMESTAMPTZ,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fiscal_notas_data ON fiscal_notas (data DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fiscal_nota_autorizada
  ON fiscal_notas (data, lower(cliente_nome))
  WHERE status = 'autorizada';

CREATE TABLE IF NOT EXISTS fiscal_eventos (
  id TEXT PRIMARY KEY,
  nota_id TEXT NOT NULL REFERENCES fiscal_notas(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL,
  sequencia INTEGER NOT NULL DEFAULT 1,
  justificativa TEXT NOT NULL DEFAULT '',
  cstat TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT '',
  xml_proc TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_inutilizacoes (
  id TEXT PRIMARY KEY,
  serie INTEGER NOT NULL,
  numero_ini INTEGER NOT NULL,
  numero_fim INTEGER NOT NULL,
  ano TEXT NOT NULL DEFAULT '',
  justificativa TEXT NOT NULL DEFAULT '',
  cstat TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT '',
  xml_proc TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS financeiro_lancamentos (
  id TEXT PRIMARY KEY,
  data DATE NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'entrada',
  descricao TEXT NOT NULL DEFAULT '',
  valor NUMERIC NOT NULL DEFAULT 0,
  cliente TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_financeiro_data ON financeiro_lancamentos (data DESC);

ALTER TABLE fiscal_notas ADD COLUMN IF NOT EXISTS datas TEXT NOT NULL DEFAULT '';
ALTER TABLE fiscal_notas ADD COLUMN IF NOT EXISTS pago BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE fiscal_notas ADD COLUMN IF NOT EXISTS pago_em TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS fiscal_recebimentos (
  cliente_chave TEXT NOT NULL,
  cliente_nome TEXT NOT NULL,
  data DATE NOT NULL,
  recebido BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (cliente_chave, data)
);

CREATE TABLE IF NOT EXISTS fiscal_envios (
  cliente_chave TEXT NOT NULL,
  cliente_nome TEXT NOT NULL,
  data DATE NOT NULL,
  valor NUMERIC NOT NULL,
  recebido BOOLEAN NOT NULL DEFAULT FALSE,
  recebido_em TIMESTAMPTZ,
  itens TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (cliente_chave, data)
);
ALTER TABLE fiscal_envios ADD COLUMN IF NOT EXISTS itens TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS fiscal_valor_caixa (
  data DATE NOT NULL,
  mercadoria_chave TEXT NOT NULL,
  mercadoria TEXT NOT NULL,
  valor NUMERIC NOT NULL,
  PRIMARY KEY (data, mercadoria_chave)
);

CREATE TABLE IF NOT EXISTS fiscal_precos_caixa (
  cliente_chave TEXT NOT NULL,
  cliente_nome TEXT NOT NULL,
  data DATE NOT NULL,
  mercadoria_chave TEXT NOT NULL,
  mercadoria TEXT NOT NULL,
  valor NUMERIC NOT NULL,
  PRIMARY KEY (cliente_chave, data, mercadoria_chave)
);

-- Qtd feita só do relatório. Não altera a folha do dia.
CREATE TABLE IF NOT EXISTS ajustes_relatorio (
  entrada_id TEXT PRIMARY KEY REFERENCES entradas(id) ON DELETE CASCADE,
  feita_boa NUMERIC,
  feita_aa NUMERIC,
  feita_a NUMERIC,
  feita_fraca NUMERIC,
  feita_perda NUMERIC,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
