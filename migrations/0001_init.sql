-- GD Finanzas: esquema inicial
-- Montos en unidades menores (centavos): $45.000 COP = 4500000. Así se soportan USD/EUR con decimales.

CREATE TABLE people (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL,
  aliases          TEXT NOT NULL DEFAULT '',      -- separados por coma: "mamá,mama,ma"
  telegram_id      INTEGER UNIQUE,
  telegram_chat_id INTEGER,
  is_admin         INTEGER NOT NULL DEFAULT 0,
  active           INTEGER NOT NULL DEFAULT 1,
  default_book_id  INTEGER,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_hour    INTEGER NOT NULL DEFAULT 20,   -- hora local (0-23)
  weekly_summary   INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE households (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE household_members (
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  person_id    INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  PRIMARY KEY (household_id, person_id)
);

-- Un "libro" es un conjunto de cuentas y movimientos: personal (de una persona) o del hogar (compartido).
CREATE TABLE books (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('personal', 'household')),
  owner_person_id INTEGER REFERENCES people(id),
  household_id    INTEGER REFERENCES households(id),
  currency        TEXT NOT NULL DEFAULT 'COP',
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((kind = 'personal' AND owner_person_id IS NOT NULL) OR (kind = 'household' AND household_id IS NOT NULL))
);

-- Cuentas: donde está la plata (efectivo, bancos, billeteras, ahorro, tarjetas de crédito)
-- y también deudas ("debt": yo debo, saldo negativo) y préstamos dados ("receivable": me deben, saldo positivo).
CREATE TABLE accounts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id         INTEGER NOT NULL REFERENCES books(id),
  name            TEXT NOT NULL,
  kind            TEXT NOT NULL DEFAULT 'bank'
                  CHECK (kind IN ('cash', 'bank', 'wallet', 'savings', 'credit', 'debt', 'receivable', 'other')),
  currency        TEXT NOT NULL DEFAULT 'COP',
  opening_balance INTEGER NOT NULL DEFAULT 0,
  aliases         TEXT NOT NULL DEFAULT '',
  is_default      INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1,
  sort            INTEGER NOT NULL DEFAULT 0,
  counterparty    TEXT NOT NULL DEFAULT '',  -- a quién se le debe / quién debe
  principal       INTEGER,                   -- monto original de la deuda o préstamo (para ver el avance)
  installment     INTEGER,                   -- cuota sugerida para abonar
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE categories (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id),
  name    TEXT NOT NULL,
  kind    TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense', 'income')),
  emoji   TEXT NOT NULL DEFAULT '',
  aliases TEXT NOT NULL DEFAULT '',
  active  INTEGER NOT NULL DEFAULT 1,
  sort    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE transactions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id       INTEGER NOT NULL REFERENCES books(id),
  type          TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'adjust')),
  amount        INTEGER NOT NULL,            -- siempre positivo, salvo 'adjust' (con signo)
  currency      TEXT NOT NULL DEFAULT 'COP',
  account_id    INTEGER REFERENCES accounts(id),
  to_account_id INTEGER REFERENCES accounts(id),
  to_amount     INTEGER,                     -- solo transferencias entre monedas distintas
  category_id   INTEGER REFERENCES categories(id),
  description   TEXT NOT NULL DEFAULT '',
  occurred_on   TEXT NOT NULL,               -- YYYY-MM-DD (hora local)
  person_id     INTEGER REFERENCES people(id),   -- de quién es el gasto
  created_by    INTEGER REFERENCES people(id),   -- quién lo registró
  source        TEXT NOT NULL DEFAULT 'quick' CHECK (source IN ('quick', 'ai', 'photo', 'web', 'command')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at    TEXT
);
CREATE INDEX idx_tx_book_date ON transactions(book_id, occurred_on);
CREATE INDEX idx_tx_creator ON transactions(created_by, created_at);

-- Registros pendientes de confirmar en el chat (los que vienen de IA o foto)
CREATE TABLE drafts (
  id         TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id),
  chat_id    INTEGER NOT NULL,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Conversación de varios pasos (por ejemplo: "escribe el nuevo monto")
CREATE TABLE chat_state (
  person_id  INTEGER PRIMARY KEY REFERENCES people(id),
  state      TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE invites (
  code       TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

CREATE TABLE login_tokens (
  token_hash TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  person_id  INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE reminder_log (
  person_id INTEGER NOT NULL,
  day       TEXT NOT NULL,
  kind      TEXT NOT NULL,
  PRIMARY KEY (person_id, day, kind)
);

-- Consumo de IA, para ver el costo real en el panel
CREATE TABLE ai_usage (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id     INTEGER,
  model         TEXT NOT NULL,
  kind          TEXT NOT NULL,      -- text | photo
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Mensajes "enviados" cuando TELEGRAM_DRY_RUN=1 (pruebas locales)
CREATE TABLE outbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  method     TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Plantillas de categorías que se copian al crear un libro
CREATE TABLE category_templates (
  book_kind TEXT NOT NULL,
  name      TEXT NOT NULL,
  kind      TEXT NOT NULL,
  emoji     TEXT NOT NULL DEFAULT '',
  aliases   TEXT NOT NULL DEFAULT '',
  sort      INTEGER NOT NULL DEFAULT 0
);

INSERT INTO category_templates (book_kind, name, kind, emoji, aliases, sort) VALUES
  ('household', 'Mercado',        'expense', '🛒', 'mercado,supermercado,tienda,d1,ara,exito,éxito,olimpica,carulla,verduras,fruta,carne,pan,panaderia,panadería,leche,huevos,arroz,carniceria,carnicería,fruver,plaza', 1),
  ('household', 'Servicios',      'expense', '💡', 'luz,agua,gas,internet,celular,plan,recibo,servicios,energia,energía', 2),
  ('household', 'Arriendo',       'expense', '🏠', 'arriendo,alquiler,administracion,administración', 3),
  ('household', 'Transporte',     'expense', '🚌', 'bus,taxi,uber,didi,pasaje,pasajes,gasolina,transmilenio,sitp,parqueadero,peaje', 4),
  ('household', 'Salud',          'expense', '💊', 'droga,drogueria,droguería,medicina,medicamento,cita,eps,farmacia,odontologo', 5),
  ('household', 'Cuidado familiar', 'expense', '🧓', 'cuidado,cuidadora,asistente,enfermera,abuela,abuelo', 6),
  ('household', 'Comida fuera',   'expense', '🍽️', 'almuerzo,restaurante,corrientazo,domicilio,pizza,hamburguesa,empanada,cafe,café', 7),
  ('household', 'Hogar',          'expense', '🧹', 'aseo,ferreteria,ferretería,muebles,arreglo,reparacion,reparación', 8),
  ('household', 'Deudas',         'expense', '💳', 'cuota,deuda,prestamo,préstamo,tarjeta,credito,crédito,abono', 9),
  ('household', 'Iglesia',        'expense', '⛪', 'diezmo,diezmos,ofrenda,ofrendas,voto,votos', 10),
  ('household', 'Otros',          'expense', '📦', 'otro,otros,varios', 99),
  ('household', 'Salario',        'income',  '💰', 'salario,sueldo,quincena,nomina,nómina,pago', 1),
  ('household', 'Otros ingresos', 'income',  '➕', 'ingreso,venta,regalo,bono', 2),

  ('personal', 'Comida',          'expense', '🍔', 'comida,almuerzo,desayuno,cena,pizza,hamburguesa,restaurante,domicilio', 1),
  ('personal', 'Transporte',      'expense', '🚌', 'bus,taxi,uber,didi,pasaje,pasajes,transmilenio,sitp,civica,cívica', 2),
  ('personal', 'Moto',            'expense', '🏍️', 'moto,gasolina,parqueadero,parquadero,taller,soat,tecnomecanica', 3),
  ('personal', 'Chuches',         'expense', '🍬', 'chuches,dulces,mecato,snack,helado,gaseosa', 4),
  ('personal', 'Suscripciones',   'expense', '🔁', 'suscripcion,suscripción,netflix,spotify,adobe,claude,youtube', 5),
  ('personal', 'Iglesia',         'expense', '⛪', 'diezmo,diezmos,ofrenda,ofrendas,voto,votos', 6),
  ('personal', 'Salud',           'expense', '💊', 'droga,medicina,ortodoncia,cita,odontologo', 7),
  ('personal', 'Salidas',         'expense', '🎉', 'salida,cine,paseo,parque', 8),
  ('personal', 'Regalos',         'expense', '🎁', 'regalo,cumpleaños,cumpleanos', 9),
  ('personal', 'Deudas',          'expense', '💳', 'deuda,cuota,abono', 10),
  ('personal', 'Varios',          'expense', '📦', 'varios,otro,otros,compra,aliexpress', 99),
  ('personal', 'Pago',            'income',  '💰', 'pago,salario,sueldo,nomina,nómina', 1),
  ('personal', 'Venta',           'income',  '🏷️', 'venta,vendi,vendí', 2),
  ('personal', 'Otros ingresos',  'income',  '➕', 'ingreso,regalo,bono,intereses', 3);
