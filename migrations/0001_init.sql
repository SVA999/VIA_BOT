-- VIA: esquema inicial (consolidado hasta v1.0, ver ADR-0008)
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

-- Categorías GLOBALES: las mismas para todos los libros (ADR-0005). Se ordenan por uso, no a mano.
CREATE TABLE categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense', 'income')),
  emoji      TEXT NOT NULL DEFAULT '',
  aliases    TEXT NOT NULL DEFAULT '',   -- palabras clave separadas por coma
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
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
  source        TEXT NOT NULL DEFAULT 'quick' CHECK (source IN ('quick', 'ai', 'photo', 'web', 'command', 'schedule')),
  schedule_id   INTEGER REFERENCES schedules(id),  -- lo creó un programado (PROG-10)
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at    TEXT
);
CREATE INDEX idx_tx_book_date ON transactions(book_id, occurred_on);
CREATE INDEX idx_tx_creator ON transactions(created_by, created_at);
CREATE INDEX idx_tx_category ON transactions(category_id, occurred_on);

-- Movimientos programados (spec 012): ingresos, gastos y pagos que se repiten cada mes o cada año.
CREATE TABLE schedules (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id       INTEGER NOT NULL REFERENCES books(id),
  type          TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),  -- transfer = pago a deuda/tarjeta
  name          TEXT NOT NULL,
  amount        INTEGER NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'COP',
  account_id    INTEGER NOT NULL REFERENCES accounts(id),
  to_account_id INTEGER REFERENCES accounts(id),
  category_id   INTEGER REFERENCES categories(id),
  person_id     INTEGER REFERENCES people(id),
  created_by    INTEGER REFERENCES people(id),
  frequency     TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'yearly')),
  day           INTEGER NOT NULL CHECK (day BETWEEN 0 AND 28),  -- 0 = último día del mes
  month         INTEGER CHECK (month BETWEEN 1 AND 12),          -- solo anuales
  mode          TEXT NOT NULL DEFAULT 'auto' CHECK (mode IN ('auto', 'remind')),
  starts_on     TEXT NOT NULL,
  ends_on       TEXT,
  paused        INTEGER NOT NULL DEFAULT 0,
  active        INTEGER NOT NULL DEFAULT 1,  -- 0 = borrado o terminado (deuda pagada)
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_schedules_book ON schedules(book_id, active);

-- Cada ocurrencia de un programado, una sola vez (PROG-1): la clave primaria impide duplicar.
CREATE TABLE schedule_runs (
  schedule_id    INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
  due_on         TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('done', 'pending', 'skipped')),
  transaction_id INTEGER REFERENCES transactions(id),
  resolved_by    INTEGER REFERENCES people(id),
  remind_on      TEXT,                          -- cuándo (re)enviar el recordatorio; NULL = ya enviado
  notices        TEXT NOT NULL DEFAULT '[]',    -- [[chat_id, message_id], …] para mostrar a todos quién lo resolvió
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (schedule_id, due_on)
);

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

-- Categorías iniciales (spec 006). Las palabras clave permiten registrar sin IA: "45000 d1" -> Mercado.
INSERT INTO categories (name, kind, emoji, aliases) VALUES
  ('Mercado',          'expense', '🛒', 'mercado,supermercado,tienda,d1,ara,exito,éxito,olimpica,carulla,verduras,fruta,carne,pan,panaderia,panadería,leche,huevos,arroz,carniceria,carnicería,fruver,plaza'),
  ('Comida fuera',     'expense', '🍽️', 'almuerzo,desayuno,cena,restaurante,corrientazo,domicilio,pizza,hamburguesa,empanada,cafe,café,comida'),
  ('Servicios',        'expense', '💡', 'luz,agua,gas,internet,celular,plan,recibo,servicios,energia,energía'),
  ('Arriendo',         'expense', '🏠', 'arriendo,alquiler,administracion,administración'),
  ('Transporte',       'expense', '🚌', 'bus,taxi,uber,didi,pasaje,pasajes,transmilenio,sitp,metro,civica,cívica'),
  ('Vehículo',         'expense', '🏍️', 'moto,carro,gasolina,parqueadero,peaje,taller,soat,tecnomecanica,tecnomecánica,llantas'),
  ('Salud',            'expense', '💊', 'droga,drogueria,droguería,medicina,medicamento,cita,eps,farmacia,odontologo,odontólogo,ortodoncia'),
  ('Educación',        'expense', '📚', 'colegio,universidad,matricula,matrícula,curso,libros,utiles,útiles,pension,pensión'),
  ('Hogar',            'expense', '🧹', 'aseo,ferreteria,ferretería,muebles,arreglo,reparacion,reparación,electrodomestico'),
  ('Cuidado familiar', 'expense', '🧓', 'cuidado,cuidadora,asistente,enfermera,abuela,abuelo'),
  ('Ropa',             'expense', '👕', 'ropa,zapatos,tenis,camisa,pantalon,pantalón'),
  ('Suscripciones',    'expense', '🔁', 'suscripcion,suscripción,netflix,spotify,youtube,disney,adobe,icloud'),
  ('Salidas',          'expense', '🎉', 'salida,cine,paseo,parque,bar,fiesta'),
  ('Regalos',          'expense', '🎁', 'regalo,regalos,cumpleaños,cumpleanos,detalle'),
  ('Antojos',          'expense', '🍬', 'antojo,dulces,mecato,snack,helado,gaseosa,chuches'),
  ('Donaciones',       'expense', '🤲', 'donacion,donación,diezmo,diezmos,ofrenda,ofrendas,limosna'),
  ('Mascotas',         'expense', '🐾', 'mascota,perro,gato,veterinario,concentrado'),
  ('Otros',            'expense', '📦', 'otro,otros,varios,compra'),
  ('Salario',          'income',  '💰', 'salario,sueldo,quincena,nomina,nómina'),
  ('Ventas',           'income',  '🏷️', 'venta,ventas,vendi,vendí'),
  ('Bonos',            'income',  '🎟️', 'bono,bonos,sodexo,tarjeta bono'),
  ('Otros ingresos',   'income',  '➕', 'ingreso,intereses,regalo recibido');
