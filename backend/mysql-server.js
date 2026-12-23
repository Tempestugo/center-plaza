'use strict';

try { require('dotenv').config(); } catch (e) { }

const express = require('express');
const cors = require('cors');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.use(cors({
  origin: function (origin, callback) {
    const allowed = [
      process.env.FRONTEND_URL || 'https://centerplazahotel.com.br',
      'https://centerplazahotel.com.br',
      'http://localhost:5173',
      'http://localhost:3000'
    ];
    if (!origin || allowed.includes(origin)) return callback(null, true);
    return callback(new Error('Bloqueado pelo CORS'));
  },
  credentials: true
}));

router.use((req, res, next) => {
  console.log(new Date().toISOString() + ' - ' + req.method + ' /api' + req.path);
  next();
});


router.use('/uploads', express.static(path.join(__dirname, '..', 'public', 'uploads')));



let _dbPool = null;
let dbInitializationError = null;

async function getDb() {
  if (_dbPool) return _dbPool;


  if (process.env.DB_USER && process.env.DB_NAME) {
    const cleanUser = process.env.DB_USER.replace(/^["']|["']$/g, '').trim();
    const cleanPass = process.env.DB_PASSWORD ? process.env.DB_PASSWORD.replace(/^["']|["']$/g, '') : '';
    const cleanName = process.env.DB_NAME.replace(/^["']|["']$/g, '').trim();
    let cleanHost = process.env.DB_HOST ? process.env.DB_HOST.replace(/^["']|["']$/g, '').trim() : '127.0.0.1';
    if (cleanHost === 'localhost') cleanHost = '127.0.0.1';

    _dbPool = mysql.createPool({
      host: cleanHost,
      user: cleanUser,
      password: cleanPass,
      database: cleanName,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      decimalNumbers: true
    });
  } else if (process.env.DATABASE_URL) {
    const cleanUrl = process.env.DATABASE_URL.replace(/^["']|["']$/g, '').trim();
    _dbPool = mysql.createPool({
      uri: cleanUrl,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      decimalNumbers: true
    });
  } else {
    throw new Error('Credenciais do banco não configuradas nas Variáveis de Ambiente.');
  }


  const connection = await _dbPool.getConnection();
  connection.release();
  return _dbPool;
}

async function initDatabase() {
  const db = await getDb();


  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT PRIMARY KEY AUTO_INCREMENT,
      username VARCHAR(255) UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT DEFAULT 'user'
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS hotels (
      id INT PRIMARY KEY AUTO_INCREMENT,
      name TEXT NOT NULL,
      address TEXT, city TEXT, state TEXT, zip_code TEXT,
      phone TEXT, email TEXT, website TEXT, description TEXT, amenities JSON,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS room_types (
      id INT PRIMARY KEY AUTO_INCREMENT,
      hotel_id INT,
      name TEXT NOT NULL, description TEXT,
      size_sqm DECIMAL(10, 2), bed_type TEXT, bed_count INT,
      max_occupancy INT, amenities JSON, bathroom_type TEXT,
      smoking_allowed BOOLEAN, price_per_night DECIMAL(10, 2),
      is_active BOOLEAN DEFAULT 1,
      total_units INT DEFAULT 1,
      stripe_price_id TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY(hotel_id) REFERENCES hotels(id)
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS room_images (
      id INT PRIMARY KEY AUTO_INCREMENT,
      room_type_id INT,
      image_data LONGTEXT, image_type VARCHAR(255), display_order INT,
      url VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(room_type_id) REFERENCES room_types(id) ON DELETE CASCADE
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS reservations (
      id INT PRIMARY KEY AUTO_INCREMENT,
      hotel_id INT, room_type_id INT,
      guest_name TEXT, guest_email TEXT, guest_phone TEXT, guest_document TEXT,
      card_holder_name TEXT,
      check_in_date DATE, check_out_date DATE, number_of_guests INT,
      total_amount DECIMAL(10, 2), special_requests TEXT,
      status VARCHAR(50) DEFAULT 'pending',
      stripe_payment_intent_id TEXT,
      payment_status VARCHAR(50) DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY(hotel_id) REFERENCES hotels(id),
      FOREIGN KEY(room_type_id) REFERENCES room_types(id)
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      \`key\` VARCHAR(255) PRIMARY KEY,
      response TEXT, status_code INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id INT PRIMARY KEY AUTO_INCREMENT,
      reservation_id INT,
      sender_role VARCHAR(10) CHECK(sender_role IN ('admin','guest')),
      content TEXT, \`read\` BOOLEAN DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(reservation_id) REFERENCES reservations(id)
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS contacts (
      id INT PRIMARY KEY AUTO_INCREMENT,
      name TEXT, email TEXT, message TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS refund_requests (
      id INT PRIMARY KEY AUTO_INCREMENT,
      reservation_id INT NOT NULL,
      requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      reason TEXT,
      status VARCHAR(20) DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      refund_type VARCHAR(20) DEFAULT 'full' CHECK(refund_type IN ('full','partial','none')),
      refund_amount DECIMAL(10, 2),
      approved_by TEXT,
      approved_at DATETIME,
      rejected_reason TEXT,
      stripe_refund_id TEXT,
      stripe_refund_status TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(reservation_id) REFERENCES reservations(id)
    );`);
  await db.query(`CREATE TABLE IF NOT EXISTS settings (\`key\` VARCHAR(255) PRIMARY KEY, value TEXT)`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS custom_rates (
      id INT PRIMARY KEY AUTO_INCREMENT,
      room_type_id INT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      price_per_night DECIMAL(10, 2) NOT NULL,
      label VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(room_type_id) REFERENCES room_types(id) ON DELETE CASCADE
    );`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS room_blocks (
      id INT PRIMARY KEY AUTO_INCREMENT,
      room_type_id INT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      reason TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(room_type_id) REFERENCES room_types(id) ON DELETE CASCADE
    );`);



  try { await db.query("ALTER TABLE reservations ADD COLUMN stripe_payment_intent_id TEXT"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN stripe_price_id TEXT"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_images ADD COLUMN url VARCHAR(255)"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE reservations ADD COLUMN payment_status VARCHAR(50) DEFAULT 'pending'"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN is_active BOOLEAN DEFAULT 1"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN is_visible BOOLEAN DEFAULT 1"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN total_units INT DEFAULT 1"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN breakfast_mode VARCHAR(30) DEFAULT 'none'"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN breakfast_price DECIMAL(10,2) DEFAULT NULL"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN promo_badge_text VARCHAR(255) DEFAULT NULL"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try {
    await db.query("ALTER TABLE room_types ADD COLUMN black_friday_promo BOOLEAN DEFAULT 0");
    await db.query("UPDATE room_types SET black_friday_promo = 1 WHERE id = 1");
  } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE room_types ADD COLUMN free_breakfast_3nights BOOLEAN DEFAULT 0"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await db.query("ALTER TABLE settings MODIFY COLUMN value LONGTEXT"); } catch (e) { }
  try { await db.query("ALTER TABLE reservations ADD COLUMN card_holder_name TEXT"); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  // Limpar tarifas anuais antigas sem rótulo que sobrescreviam o preço base (ex: 205 sobre 206)
  try { await db.query("DELETE FROM custom_rates WHERE DATEDIFF(end_date, start_date) > 60 AND (label IS NULL OR label = '')"); } catch (e) { }

  // Migração única das tarifas Com Café / Sem Café (Individual, Duplo/Casal, Triplo e Quádruplo)
  try {
    const [[migrated]] = await db.query("SELECT value FROM settings WHERE `key` = 'tarifas_com_cafe_2026_12'");
    if (!migrated) {
      const [allRooms] = await db.query("SELECT * FROM room_types");
      let hasQuad = false;
      for (const rm of allRooms) {
        const lower = (rm.name || '').toLowerCase();
        if (lower.includes('solteiro') || lower.includes('individual') || Number(rm.max_occupancy) === 1) {
          await db.execute(
            "UPDATE room_types SET price_per_night = 161.88, breakfast_price = 186.88, breakfast_mode = 'optional', max_occupancy = 1 WHERE id = ?",
            [rm.id]
          );
        } else if (lower.includes('triplo') || Number(rm.max_occupancy) === 3) {
          const desc = (rm.description && rm.description.trim().length > 10)
            ? rm.description
            : 'Quarto espaçoso para até 3 pessoas com opção de 3 camas de solteiro ou 1 cama de casal + 1 cama de solteiro. Ambiente climatizado com Wi-Fi e TV.';
          await db.execute(
            "UPDATE room_types SET price_per_night = 323.76, breakfast_price = 398.76, breakfast_mode = 'optional', max_occupancy = 3, description = ? WHERE id = ?",
            [desc, rm.id]
          );
        } else if (lower.includes('quádruplo') || lower.includes('quadruplo') || lower.includes('beliche') || Number(rm.max_occupancy) >= 4) {
          hasQuad = true;
          const desc = 'Quarto amplo para até 4 pessoas com opção de 2 beliches, 1 cama de casal + 2 camas de solteiro ou 1 cama de casal + 1 beliche. Ideal para famílias e grupos.';
          await db.execute(
            "UPDATE room_types SET name = 'Quarto Quádruplo', price_per_night = 435.85, breakfast_price = 535.85, breakfast_mode = 'optional', max_occupancy = 4, description = ?, is_active = 1, is_visible = 1 WHERE id = ?",
            [desc, rm.id]
          );
        } else if (lower.includes('duplo') || lower.includes('casal') || Number(rm.max_occupancy) === 2) {
          await db.execute(
            "UPDATE room_types SET price_per_night = 206.03, breakfast_price = 256.03, breakfast_mode = 'optional', max_occupancy = 2 WHERE id = ?",
            [rm.id]
          );
        }
      }
      if (!hasQuad) {
        const [[hotelRow]] = await db.query("SELECT id FROM hotels LIMIT 1");
        if (hotelRow) {
          await db.execute(
            "INSERT INTO room_types (hotel_id, name, description, bed_type, bed_count, max_occupancy, amenities, bathroom_type, smoking_allowed, price_per_night, is_active, is_visible, total_units, breakfast_mode, breakfast_price) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
              hotelRow.id,
              'Quarto Quádruplo',
              'Quarto amplo para até 4 pessoas com opção de 2 beliches, 1 cama de casal + 2 camas de solteiro ou 1 cama de casal + 1 beliche. Ideal para famílias e grupos.',
              'Quádruplo',
              4,
              4,
              JSON.stringify(['Ar condicionado', 'TV', 'Wi-Fi', 'Frigobar']),
              'Privativo',
              0,
              435.85,
              1,
              1,
              2,
              'optional',
              535.85
            ]
          );
        }
      }
      await db.execute(
        "INSERT INTO settings (`key`, value) VALUES ('default_breakfast_price', '25') ON DUPLICATE KEY UPDATE value = '25'"
      );
      await db.execute(
        "INSERT INTO settings (`key`, value) VALUES ('tarifas_com_cafe_2026_12', 'done') ON DUPLICATE KEY UPDATE value = 'done'"
      );
      console.log('✅ Migração de tarifas Com Café / Sem Café concluída.');
    }
  } catch (e) { console.error('Erro migração tarifas:', e.message); }

  // Migração única: separar em dois tipos de quarto (Com Café vs Sem Café) e criar cópias Sem Café com as mesmas fotos
  try {
    const [[sepMigrated]] = await db.query("SELECT value FROM settings WHERE `key` = 'quartos_separados_cafe_2026_12'");
    if (!sepMigrated) {
      const [allRooms] = await db.query("SELECT * FROM room_types WHERE is_visible IS NULL OR is_visible = 1");
      const targets = [
        { match: (r) => (r.name || '').toLowerCase().includes('solteiro') || (r.name || '').toLowerCase().includes('individual') || Number(r.max_occupancy) === 1, withCafe: 186.88, withoutCafe: 161.88, cafeValue: 25.00, occ: 1 },
        { match: (r) => (r.name || '').toLowerCase().includes('triplo') || Number(r.max_occupancy) === 3, withCafe: 398.76, withoutCafe: 323.76, cafeValue: 75.00, occ: 3 },
        { match: (r) => (r.name || '').toLowerCase().includes('quádruplo') || (r.name || '').toLowerCase().includes('quadruplo') || (r.name || '').toLowerCase().includes('beliche') || Number(r.max_occupancy) >= 4, withCafe: 535.85, withoutCafe: 435.85, cafeValue: 100.00, occ: 4 },
        { match: (r) => (r.name || '').toLowerCase().includes('duplo') || (r.name || '').toLowerCase().includes('casal') || Number(r.max_occupancy) === 2, withCafe: 256.03, withoutCafe: 206.03, cafeValue: 50.00, occ: 2 },
      ];

      for (const rm of allRooms) {
        if ((rm.name || '').toLowerCase().includes('sem café') || (rm.name || '').toLowerCase().includes('sem cafe')) continue;
        const spec = targets.find(t => t.match(rm));
        if (!spec) continue;

        let am = [];
        try {
          am = Array.isArray(rm.amenities) ? rm.amenities : JSON.parse(rm.amenities || '[]');
        } catch { am = []; }
        const amWithCafe = Array.from(new Set([...am, 'Café da manhã']));
        const amWithoutCafe = am.filter(a => typeof a === 'string' && !a.toLowerCase().includes('café') && !a.toLowerCase().includes('cafe'));

        // 1. Atualiza o quarto atual para ser a versão COM CAFÉ DA MANHÃ
        await db.execute(
          "UPDATE room_types SET price_per_night = ?, breakfast_mode = 'included', breakfast_price = ?, amenities = ? WHERE id = ?",
          [spec.withCafe, spec.cafeValue, JSON.stringify(amWithCafe), rm.id]
        );

        // 2. Cria a versão SEM CAFÉ DA MANHÃ (caso ainda não exista)
        const noCafeName = `${rm.name} (Sem Café)`;
        const [[existingNoCafe]] = await db.query("SELECT id FROM room_types WHERE name = ?", [noCafeName]);
        if (!existingNoCafe) {
          const [ins] = await db.execute(
            "INSERT INTO room_types (hotel_id,name,description,size_sqm,bed_type,bed_count,max_occupancy,amenities,bathroom_type,smoking_allowed,price_per_night,is_active,is_visible,total_units,breakfast_mode,breakfast_price,promo_badge_text,black_friday_promo,free_breakfast_3nights) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            [
              rm.hotel_id || 1,
              noCafeName,
              rm.description || '',
              rm.size_sqm || 0,
              rm.bed_type || '',
              rm.bed_count || 1,
              spec.occ,
              JSON.stringify(amWithoutCafe),
              rm.bathroom_type || 'Privativo',
              rm.smoking_allowed ? 1 : 0,
              spec.withoutCafe,
              rm.is_active !== 0 ? 1 : 0,
              1,
              rm.total_units || 1,
              'none',
              null,
              null,
              0,
              0
            ]
          );
          const newRoomId = ins.insertId;
          // Copia as imagens do quarto original para a versão Sem Café
          const [imgs] = await db.query("SELECT image_data, image_type, url, display_order FROM room_images WHERE room_type_id = ?", [rm.id]);
          for (const img of imgs) {
            await db.execute(
              "INSERT INTO room_images (room_type_id, image_data, image_type, url, display_order) VALUES (?,?,?,?,?)",
              [newRoomId, img.image_data, img.image_type, img.url, img.display_order || 0]
            );
          }
        }
      }

      await db.execute(
        "INSERT INTO settings (`key`, value) VALUES ('quartos_separados_cafe_2026_12', 'done') ON DUPLICATE KEY UPDATE value = 'done'"
      );
      console.log('✅ Migração quartos separados (Com Café / Sem Café) concluída.');
    }
  } catch (e) { console.error('Erro migração quartos separados:', e.message); }



  const [[admin]] = await db.query("SELECT id FROM users WHERE username = 'admin@centerplaza.com'");
  if (!admin) {
    const adminPassword = process.env.ADMIN_PASSWORD || 'CenterPlaza@2026!';
    const hash = await bcrypt.hash(adminPassword, 12);
    await db.execute("INSERT INTO users (username, password, role) VALUES (?, ?, ?)",
      ['admin@centerplaza.com', hash, 'admin']);
    console.log('✅ Admin criado: admin@centerplaza.com / ' + adminPassword);
  }


  const [[hCount]] = await db.query("SELECT COUNT(*) as c FROM hotels");
  if (hCount.c === 0) {
    await db.execute(
      "INSERT INTO hotels (name, address, city, state, description, amenities) VALUES (?, ?, ?, ?, ?, ?)",
      ['Center Plaza Hotel', 'Av. Central, 100', 'São Paulo', 'SP',
        'O melhor hotel da região.',
        JSON.stringify(['Wi-Fi', 'Café da manhã', 'Estacionamento', 'Piscina'])]
    );
    console.log('✅ Hotel seed criado');
  }


  const [[rCount]] = await db.query("SELECT COUNT(*) as c FROM room_types");
  if (rCount.c === 0) {
    const [[hotel]] = await db.query("SELECT id FROM hotels LIMIT 1");
    if (hotel) {
      await db.execute(
        "INSERT INTO room_types (hotel_id, name, description, price_per_night, max_occupancy, amenities) VALUES (?, ?, ?, ?, ?, ?)",
        [hotel.id, 'Suíte Luxo', 'Quarto espaçoso com vista panorâmica.', 250.00, 2,
        JSON.stringify(['Ar condicionado', 'TV 50"', 'Frigobar', 'Hidromassagem'])]
      );
      console.log('✅ Quarto seed criado');
    }
  }
}

async function cleanupPendingReservations(db) {
  try {
    const [result] = await db.execute(
      "UPDATE reservations SET status='cancelled' WHERE status='pending' AND created_at < NOW() - INTERVAL 30 MINUTE"
    );
    if (result.affectedRows > 0) {
      console.log(`[Auto-Cleanup] Canceladas ${result.affectedRows} reservas pendentes expiradas.`);
    }
  } catch (err) {
    console.error("[Auto-Cleanup] Erro ao limpar reservas pendentes expiradas:", err);
  }
}

// Configura o intervalo para rodar a limpeza a cada 5 minutos
setInterval(async () => {
  try {
    if (_dbPool) {
      await cleanupPendingReservations(_dbPool);
    }
  } catch (e) {
    // Silencioso se o banco de dados não estiver pronto ou der erro
  }
}, 5 * 60 * 1000);

async function sendWebhookNotification(reservation) {
  // =======================================================
  // 1. DISPARO DIRETO DE WHATSAPP (NODE.JS -> EVOLUTION API)
  // =======================================================
  const EVOLUTION_URL = process.env.EVOLUTION_URL;
  const EVOLUTION_API_KEY = process.env.EVOLUTION_API_KEY;
  const EVOLUTION_INSTANCE = process.env.EVOLUTION_INSTANCE;

  if (EVOLUTION_URL && EVOLUTION_API_KEY) {
    try {
      const telefone = reservation.guest_phone || reservation.phone;
      if (telefone) {
        // Limpeza e formatação correta do número de telefone brasileiro
        let numeroLimpo = String(telefone).replace(/\D/g, '');
        if (numeroLimpo.startsWith('0')) numeroLimpo = numeroLimpo.substring(1);
        
        // Se o número tiver 10 ou 11 dígitos (DDD + número), adiciona o código do Brasil 55
        if (numeroLimpo.length === 10 || numeroLimpo.length === 11) {
          numeroLimpo = "55" + numeroLimpo;
        }

        // Formatar data isolando o fuso horário para evitar bugs
        const formatarData = (dataSQL) => {
          if (!dataSQL) return "";
          return new Date(dataSQL).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
        };

        const checkIn = formatarData(reservation.check_in_date);
        const checkOut = formatarData(reservation.check_out_date);
        const valor = parseFloat(reservation.total_amount || 0).toFixed(2);

        let mensagemZap = "";

        if (reservation.status === 'confirmed' && reservation.payment_status === 'paid') {
          mensagemZap = `Olá, ${reservation.guest_name}! 🎉\n\n` +
            `Seu pagamento foi confirmado e sua reserva #${reservation.id} está garantida no *Center Plaza Hotel*.\n\n` +
            `📅 Check-in: ${checkIn}\n` +
            `📅 Check-out: ${checkOut}\n\n` +
            `Agradecemos a preferência e te esperamos ansiosos!`;
        } else {
          mensagemZap = `Olá, ${reservation.guest_name}!\n\n` +
            `Recebemos o seu pedido de reserva #${reservation.id} no *Center Plaza Hotel*. Para garantir sua acomodação, você precisa concluir o pagamento.\n\n` +
            `💰 Valor: R$ ${valor}\n\n` +
            `📧 *O link de pagamento foi enviado para o seu e-mail!* (Verifique também a caixa de spam).`;
        }

        // Montar URL da Evolution API limpando barras invertidas de escape da Hostinger (\%20 -> %20)
        let targetUrl = EVOLUTION_URL.trim().replace(/\\/g, '');
        if (!targetUrl.includes('/sendText') && !targetUrl.includes('/message/sendText')) {
          const inst = encodeURIComponent(EVOLUTION_INSTANCE || 'CENTER PLAZA');
          targetUrl = `${targetUrl.replace(/\/$/, '')}/message/sendText/${inst}`;
        } else {
          // Converte espaços para %20 sem codificar %20 existente para %2520
          targetUrl = targetUrl.replace(/ /g, '%20');
        }

        const zapResponse = await fetch(targetUrl, {
          method: "POST",
          headers: {
            "apikey": EVOLUTION_API_KEY,
            "Authorization": `Bearer ${EVOLUTION_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            number: numeroLimpo,
            text: mensagemZap,
            textMessage: {
              text: mensagemZap
            }
          })
        });

        const respText = await zapResponse.text();
        if (zapResponse.ok) {
          console.log(`[WhatsApp] ✅ Disparo enviado com sucesso para ${numeroLimpo}. Status: ${zapResponse.status}`);
        } else {
          console.error(`[WhatsApp] ❌ Erro Evolution API ao enviar para ${numeroLimpo} (URL: ${targetUrl}). Status: ${zapResponse.status}, Resposta: ${respText}`);
        }
      } else {
        console.log(`[WhatsApp] Telefone não informado para a reserva #${reservation.id}.`);
      }
    } catch (err) {
      console.error(`[WhatsApp] Erro no disparo direto:`, err.message);
    }
  } else {
    console.log(`[WhatsApp] Variáveis EVOLUTION_URL ou EVOLUTION_API_KEY ausentes no servidor. Disparo cancelado.`);
  }

  // =======================================================
  // 2. DISPARO PARA O GOOGLE APPS SCRIPT (Conteúdo Definido pelo Site)
  // =======================================================
  const appsScriptUrl = await getAppsScriptWebhookUrl();

  if (appsScriptUrl) {
    try {
      const hotelRecipients = 'contato@centerplazahotel.com.br, elcioantoniodesouza@hotmail.com';
      const idRes = reservation.id || reservation.reservationId || '0000';
      const guestName = reservation.guest_name || reservation.guestName || 'Hóspede';
      const guestEmail = reservation.guest_email || reservation.guestEmail || '';
      const roomName = reservation.room_type_name || reservation.roomName || reservation.quarto || 'Acomodação';
      const checkInBR = formatDateBR(reservation.check_in_date || reservation.checkInDate);
      const checkOutBR = formatDateBR(reservation.check_out_date || reservation.checkOutDate);
      const numGuests = reservation.number_of_guests || reservation.guests || 1;
      const totalVal = parseFloat(reservation.total_amount || reservation.totalAmount || 0).toFixed(2);
      const checkoutUrl = reservation.checkout_url || reservation.checkoutUrl || '';
      const isConfirmedPaid = reservation.status === 'confirmed' && reservation.payment_status === 'paid';

      const guestSubject = isConfirmedPaid
        ? `Reserva Confirmada! Center Plaza Hotel - #${idRes}`
        : `Ação necessária: sua reserva #${idRes} está pendente de pagamento`;

      const guestBody = isConfirmedPaid
        ? `Olá, ${guestName}!\n\nSeu pagamento foi confirmado com sucesso e sua reserva está garantida no Center Plaza Hotel.\n\n--- DETALHES DA RESERVA ---\nCódigo da Reserva: #${idRes}\nAcomodação: ${roomName}\nCheck-in: ${checkInBR}\nCheck-out: ${checkOutBR}\nHóspedes: ${numGuests}\nValor Pago: R$ ${totalVal}\n\nAgradecemos a preferência e desejamos uma excelente estadia!\n\nCenter Plaza Hotel`
        : `Olá, ${guestName}!\n\nRecebemos seu pedido de reserva no Center Plaza Hotel.\nPagamento pendente!\n\n--- DETALHES DA RESERVA ---\nCódigo da Reserva: #${idRes}\nAcomodação: ${roomName}\nCheck-in: ${checkInBR}\nCheck-out: ${checkOutBR}\nValor Total: R$ ${totalVal}\n\n${checkoutUrl ? `Para garantir sua estadia e concluir sua reserva, acesse o link abaixo:\n${checkoutUrl}\n\n` : ''}Center Plaza Hotel`;

      const hotelSubject = isConfirmedPaid
        ? `Pagamento Confirmado - Reserva #${idRes} (${guestName})`
        : `Nova Pré-Reserva Recebida - #${idRes} (${guestName})`;

      const hotelBody = isConfirmedPaid
        ? `Olá,\n\nO pagamento da reserva #${idRes} foi confirmado no sistema!\n\nHóspede: ${guestName}\nE-mail: ${guestEmail}\nAcomodação: ${roomName}\nCheck-in: ${checkInBR}\nCheck-out: ${checkOutBR}\nValor Total: R$ ${totalVal}\n\nAcesse o painel administrativo para detalhes:\nhttps://centerplazahotel.com.br/admin/reservas`
        : `Olá,\n\nUma nova pré-reserva foi criada no sistema e aguarda pagamento!\n\n--- DETALHES DA RESERVA ---\nCódigo da Reserva: #${idRes}\nAcomodação: ${roomName}\nHóspede: ${guestName}\nE-mail: ${guestEmail}\nCheck-in: ${checkInBR}\nCheck-out: ${checkOutBR}\nValor Total: R$ ${totalVal}\n\nAcesse o painel administrativo para visualizar:\nhttps://centerplazahotel.com.br/admin/reservas`;

      const payloadToSend = {
        ...reservation,
        hotelEmail: hotelRecipients,
        hotelSubject,
        hotelBody,
        guestEmail,
        guestSubject,
        guestBody,
        admin_emails: [
          'contato@centerplazahotel.com.br',
          'elcioantoniodesouza@hotmail.com'
        ],
        notification_email: hotelRecipients,
        cc_email: 'elcioantoniodesouza@hotmail.com'
      };

      const response = await fetch(appsScriptUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadToSend)
      });
      console.log(`[Webhook E-mail] Chamada Apps Script enviada para reserva #${reservation.id}. Status: ${response.status}`);
    } catch (err) {
      console.error(`[Webhook E-mail] Erro ao enviar notificação Apps Script:`, err.message);
    }
  }

  // =======================================================
  // 3. DISPARO PARA O GOOGLE ANALYTICS 4 (MEASUREMENT PROTOCOL)
  // =======================================================
  await sendGA4PurchaseEvent(reservation);
}

async function getAppsScriptWebhookUrl() {
  const DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbwotXDrK8KoDZcOVhdsPyrNHfMVKYy62y2idnQ2J2b_AdQqfe31TLRofNF9xKv2uPz_tw/exec';
  try {
    const db = await getDb();
    const [[row]] = await db.query("SELECT value FROM settings WHERE `key` = 'apps_script_webhook_url'");
    if (row && row.value && row.value.trim().startsWith('https://script.google.com/')) {
      return row.value.trim();
    }
  } catch (e) { }
  if (process.env.APPS_SCRIPT_WEBHOOK_URL && process.env.APPS_SCRIPT_WEBHOOK_URL.includes('AKfycbwotXDrK8KoDZcOVhdsPyrNHfMVKYy62y2idnQ2J2b_AdQqfe31TLRofNF9xKv2uPz_tw')) {
    return process.env.APPS_SCRIPT_WEBHOOK_URL;
  }
  return DEFAULT_URL;
}

function formatDateBR(dateStr) {
  if (!dateStr) return '';
  const s = String(dateStr).split('T')[0];
  const parts = s.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return s;
}

// Envia evento de compra (purchase) server-side para o Google Analytics 4 (Measurement Protocol)
async function sendGA4PurchaseEvent(reservation) {
  try {
    const GA4_MEASUREMENT_ID = process.env.GA4_MEASUREMENT_ID || 'G-N11Z92FBJF';
    let apiSecret = process.env.GA4_API_SECRET;

    if (!apiSecret) {
      try {
        const db = await getDb();
        const [[row]] = await db.query("SELECT value FROM settings WHERE `key` = 'ga4_api_secret'");
        if (row && row.value) apiSecret = row.value.trim();
      } catch (dbErr) {
        // Silencioso se settings não estiver pronto
      }
    }

    if (!apiSecret) {
      console.warn('[GA4 Server-Side] ⚠️ GA4_API_SECRET não configurado (nem no .env nem em settings). purchase não enviado.');
      return;
    }

    const reservationId = String(reservation.id || '');
    const totalAmount = Number(reservation.total_amount || 0);
    const clientId = reservation.stripe_payment_intent_id || `reserva_${reservationId}_${Date.now()}`;

    const payload = {
      client_id: String(clientId),
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: reservationId,
            value: totalAmount,
            currency: 'BRL',
            items: [
              {
                item_id: reservationId,
                item_name: `Reserva Hotel Center Plaza #${reservationId}`,
                price: totalAmount,
                quantity: 1
              }
            ]
          }
        }
      ]
    };

    const res = await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${GA4_MEASUREMENT_ID}&api_secret=${apiSecret}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    console.log(`[GA4 Server-Side] ✅ Compra da reserva #${reservationId} (R$ ${totalAmount}) enviada para o GA4! Status: ${res.status}`);
  } catch (err) {
    console.error('[GA4 Server-Side] ❌ Erro ao enviar purchase para o Google:', err.message);
  }
}


// ROTA DE TESTE DIRETO DE WHATSAPP DO SERVIDOR (HOSTINGER)
router.get('/admin/test-whatsapp', async (req, res) => {
  const phone = req.query.phone || '11995186866';
  const testReservation = {
    id: 'TESTE-999',
    guest_name: 'Hóspede Teste',
    guest_phone: phone,
    check_in_date: new Date().toISOString().split('T')[0],
    check_out_date: new Date().toISOString().split('T')[0],
    total_amount: 150.00,
    status: 'confirmed',
    payment_status: 'paid'
  };

  console.log(`[Test WhatsApp] Rota de teste acionada para o telefone: ${phone}`);
  try {
    await sendWebhookNotification(testReservation);
    res.json({
      success: true,
      message: `Teste de envio disparado no servidor Hostinger para ${phone}. Verifique os Logs de execução na Hostinger para confirmação.`,
      config: {
        evolution_url_presente: !!process.env.EVOLUTION_URL,
        evolution_key_presente: !!process.env.EVOLUTION_API_KEY,
        url_configurada: process.env.EVOLUTION_URL || 'NÃO CONFIGURADA'
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ROTA DE TESTE DIRETO DO WEBHOOK DE E-MAIL (GOOGLE APPS SCRIPT)
router.get('/admin/test-email-webhook', async (req, res) => {
  const email = req.query.email || 'contato@centerplazahotel.com.br';
  const testReservation = {
    id: 'TESTE-APPS-SCRIPT',
    guest_name: 'Hóspede Teste Apps Script',
    guest_email: email,
    guest_phone: '11995186866',
    check_in_date: new Date().toISOString().split('T')[0],
    check_out_date: new Date().toISOString().split('T')[0],
    total_amount: 150.00,
    status: 'confirmed',
    payment_status: 'paid'
  };

  const appsScriptUrl = await getAppsScriptWebhookUrl();

  console.log(`[Test Email Webhook] Disparando teste para ${appsScriptUrl}...`);
  try {
    const response = await fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(testReservation)
    });
    const respText = await response.text();
    res.json({
      success: true,
      status: response.status,
      targetUrl: appsScriptUrl,
      response: respText
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

function formatYMD(val) {
  if (!val) return '';
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).split('T')[0];
}

function getDatesInRange(startVal, endVal, inclusiveEnd = false) {
  const startStr = formatYMD(startVal);
  const endStr = formatYMD(endVal);
  if (!startStr || !endStr) return [];
  
  const result = [];
  const current = new Date(startStr + 'T00:00:00Z');
  const target = new Date(endStr + 'T00:00:00Z');

  if (isNaN(current.getTime()) || isNaN(target.getTime())) return [];

  let guard = 0;
  while ((inclusiveEnd ? current <= target : current < target) && guard < 366) {
    result.push(current.toISOString().split('T')[0]);
    current.setUTCDate(current.getUTCDate() + 1);
    guard++;
  }
  return result;
}

async function calculateStayPrice(db, roomTypeId, checkInStr, checkOutStr, fallbackPrice) {
  const cIn = formatYMD(checkInStr);
  const cOut = formatYMD(checkOutStr);
  const fallback = parseFloat(fallbackPrice) || 0;

  if (!cIn || !cOut || cIn >= cOut) {
    return {
      total_amount: fallback,
      nights: 1,
      daily_breakdown: []
    };
  }

  const dateList = getDatesInRange(cIn, cOut, false);
  const nights = dateList.length || 1;

  const [rates] = await db.query(
    "SELECT * FROM custom_rates WHERE (room_type_id = ? OR room_type_id IS NULL) AND start_date <= ? AND end_date >= ? AND NOT (DATEDIFF(end_date, start_date) > 60 AND (label IS NULL OR label = '')) ORDER BY room_type_id DESC, created_at DESC",
    [roomTypeId, cOut, cIn]
  );

  let totalAmount = 0;
  const breakdown = [];

  for (const dateStr of dateList) {
    const match = rates.find(r => {
      const start = formatYMD(r.start_date);
      const end = formatYMD(r.end_date);
      return dateStr >= start && dateStr <= end;
    });

    const nightPrice = match ? parseFloat(match.price_per_night) : fallback;
    totalAmount += nightPrice;
    breakdown.push({
      date: dateStr,
      price: nightPrice,
      is_custom: !!match,
      label: match ? match.label : null
    });
  }

  return {
    total_amount: Math.round(totalAmount * 100) / 100,
    nights,
    daily_breakdown: breakdown
  };
}

async function isDateBlockedOrBooked(db, roomTypeId, checkInStr, checkOutStr) {
  const cIn = formatYMD(checkInStr);
  const cOut = formatYMD(checkOutStr);

  if (!cIn || !cOut || cIn >= cOut) {
    return { blocked: true, reason: 'Período de datas inválido' };
  }

  const [blocks] = await db.query(
    "SELECT * FROM room_blocks WHERE (room_type_id = ? OR room_type_id IS NULL) AND start_date <= ? AND end_date >= ?",
    [roomTypeId, cOut, cIn]
  );

  const stayDates = getDatesInRange(cIn, cOut, false);
  for (const b of blocks) {
    const bStart = formatYMD(b.start_date);
    const bEnd = formatYMD(b.end_date);
    const overlap = stayDates.some(d => d >= bStart && d <= bEnd);
    if (overlap) {
      return {
        blocked: true,
        reason: b.reason || (b.room_type_id ? 'Quarto bloqueado nas datas selecionadas' : 'Datas indisponíveis (Bloqueio geral do hotel)')
      };
    }
  }

  const [[room]] = await db.query('SELECT is_active, total_units FROM room_types WHERE id = ?', [roomTypeId]);
  if (!room || room.is_active === 0) {
    return { blocked: true, reason: 'Quarto indisponível ou inativo' };
  }

  const totalUnits = room.total_units || 1;
  const [[conflict]] = await db.query(
    "SELECT COUNT(*) as c FROM reservations WHERE room_type_id=? AND (status='confirmed' OR (status='pending' AND created_at > NOW() - INTERVAL 30 MINUTE)) AND check_in_date < ? AND check_out_date > ?",
    [roomTypeId, cOut, cIn]
  );
  if (conflict.c >= totalUnits) {
    return { blocked: true, reason: 'Sem unidades disponíveis para as datas selecionadas' };
  }

  return { blocked: false };
}



router.use((req, res, next) => {
  if (dbInitializationError && req.path !== '/health' && req.path !== '/debug') {
    return res.status(500).json({ error: 'Banco de dados indisponível', details: dbInitializationError.message });
  }
  next();
});



const ADMIN_TOKEN = process.env.ADMIN_SECRET_TOKEN;
if (!ADMIN_TOKEN) { console.error('URGENTE: ADMIN_SECRET_TOKEN nao configurado!'); process.exit(1); }

const authMiddleware = (req, res, next) => {
  const auth = req.headers['authorization'];
  const secret = process.env.ADMIN_SECRET_TOKEN;
  req.user = (auth === secret)
    ? { role: 'admin', id: 1 }
    : { role: 'guest', id: 0 };
  next();
};

const requireAuth = (req, res, next) => {
  const token = req.headers['authorization']?.replace('Bearer ', '');
  if (token === ADMIN_TOKEN) {
    req.user = { role: 'admin', id: 1 };
    next();
  } else {
    return res.status(401).json({ error: 'Não autorizado' });
  }
};
router.use(authMiddleware);


router.patch('/auth/change-credentials', requireAuth, async (req, res) => {
  try {
    const { current_password, new_password, new_username } = req.body;
    if (!current_password) return res.status(400).json({ error: 'Senha atual obrigatória' });
    const db = await getDb();
    const [[user]] = await db.query('SELECT * FROM users WHERE role = ?', ['admin']);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado' });

    const isHashed = user.password.startsWith('$2');
    const valid = isHashed
      ? await bcrypt.compare(current_password, user.password)
      : user.password === current_password;

    if (!valid) return res.status(401).json({ error: 'Senha atual incorreta' });

    const updates = [];
    const params = [];
    if (new_password) {
      const hash = await bcrypt.hash(new_password, 12);
      updates.push('password = ?');
      params.push(hash);
    }
    if (new_username) {
      updates.push('username = ?');
      params.push(new_username);
    }
    if (updates.length === 0) return res.status(400).json({ error: 'Nada para atualizar' });
    params.push(user.id);
    await db.execute('UPDATE users SET ' + updates.join(', ') + ' WHERE id = ?', params);
    res.json({ message: 'Credenciais atualizadas com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/auth/me', (req, res) => {
  res.json({
    role: req.user.role,
    permissions: req.user.role === 'admin' ? ['view_admin', 'manage_reservations'] : ['view_public']
  });
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Usuário e senha obrigatórios' });
    const db = await getDb();
    const [[user]] = await db.query("SELECT * FROM users WHERE username = ?", [username]);
    if (!user) return res.status(401).json({ error: 'Credenciais inválidas' });

    let valid = false;
    const isHashed = user.password.startsWith('$2');
    if (isHashed) {
      valid = await bcrypt.compare(password, user.password);
    } else {
      valid = user.password === password;
      if (valid) {
        const hash = await bcrypt.hash(password, 12);
        await db.execute("UPDATE users SET password = ? WHERE id = ?", [hash, user.id]);
        console.log('🔐 Senha migrada para hash:', username);
      }
    }

    if (!valid) return res.status(401).json({ error: 'Credenciais inválidas' });

    res.json({
      token: user.role === 'admin' ? ADMIN_TOKEN : 'user-token',
      role: user.role,
      username: user.username
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password || password.length < 6) {
      return res.status(400).json({ error: 'Dados inválidos. Senha deve ter no mínimo 6 caracteres.' });
    }
    const db = await getDb();
    const hash = await bcrypt.hash(password, 12);
    await db.execute("INSERT INTO users (username, password, role) VALUES (?, ?, 'user')", [username, hash]);
    res.status(201).json({ message: 'Usuário criado com sucesso' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ error: 'Usuário já existe' });
    }
    res.status(400).json({ error: 'Dados inválidos' });
  }
});



router.get('/health', async (req, res) => {
  let dbStatus = 'disconnected';
  try {
    const db = await getDb();
    const conn = await db.getConnection();
    await conn.ping();
    conn.release();
    dbStatus = 'connected';
  } catch (e) {
    dbStatus = 'error';
  }
  res.json({
    status: 'ok', db: dbStatus,
    message: 'API do Center Plaza funcionando com MySQL'
  });
});

router.get('/debug', async (req, res) => {
  const info = { cwd: process.cwd(), node: process.version, timestamp: new Date().toISOString() };
  try {
    const db = await getDb();
    const dbName = db.pool.config.connectionConfig.database;
    const [tables] = await db.query("SELECT table_name as name FROM information_schema.tables WHERE table_schema = ?", [dbName]);
    const counts = {};
    for (const t of tables) {
      const [[r]] = await db.query('SELECT COUNT(*) as c FROM ' + t.name);
      counts[t.name] = r.c;
    }
    info.database = { connected: true, tables: counts };
  } catch (e) {
    info.database = { connected: false, error: e.message };
  }
  res.json(info);
});



router.get('/room-images/:id', async (req, res) => {
  try {
    const db = await getDb();
    const [[img]] = await db.query('SELECT image_data, image_type, url FROM room_images WHERE id = ?', [req.params.id]);
    if (!img) return res.status(404).send('Imagem não encontrada');

    if (img.url) {
      const filename = img.url.split('/').pop();
      const filepath = path.join(__dirname, '..', 'public', 'uploads', filename);
      if (require('fs').existsSync(filepath)) {
        return res.sendFile(filepath);
      }
    }

    let data = img.image_data || '';
    if (data.includes('base64,')) data = data.split('base64,')[1];
    const buf = Buffer.from(data, 'base64');
    res.writeHead(200, {
      'Content-Type': img.image_type, 'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400'
    });
    res.end(buf);
  } catch (err) { res.status(500).send('Erro interno'); }
});

router.post('/room-images/:roomId', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
    const { image_data, image_type } = req.body;
    const db = await getDb();

    const [r] = await db.execute(
      'INSERT INTO room_images (room_type_id,image_data,image_type,url,display_order) VALUES (?,?,?,?,0)',
      [req.params.roomId, image_data, image_type, null]
    );
    const finalUrl = `/api/room-images/${r.insertId}`;
    res.status(201).json({ id: r.insertId, url: finalUrl });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/room-images/:id', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
    const db = await getDb();
    const [[img]] = await db.query('SELECT id FROM room_images WHERE id = ?', [req.params.id]);
    if (!img) return res.status(404).json({ error: 'Imagem não encontrada' });
    await db.execute('DELETE FROM room_images WHERE id = ?', [req.params.id]);
    res.json({ success: true, deleted: req.params.id });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/admin/hero-image', requireAuth, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });

    const base64Data = req.file.buffer.toString('base64');
    const mimeType = req.file.mimetype || 'image/jpeg';
    const imageUrl = `data:${mimeType};base64,${base64Data}`;

    const db = await getDb();
    await db.execute("REPLACE INTO settings (`key`, value) VALUES ('hero_image', ?)", [imageUrl]);
    res.json({ url: imageUrl });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/settings/:key', async (req, res) => {
  try {
    const db = await getDb();
    const [[setting]] = await db.query('SELECT value FROM settings WHERE `key` = ?', [req.params.key]);
    res.json({ key: req.params.key, value: setting?.value || null });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/settings/:key', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    const { value } = req.body;
    await db.execute("REPLACE INTO settings (`key`, value) VALUES (?, ?)", [req.params.key, value || '']);
    res.json({ key: req.params.key, value: value || '' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



async function roomsWithImages(db, rows) {
  return Promise.all(rows.map(async (room) => {
    const [imgs] = await db.query(
      'SELECT id FROM room_images WHERE room_type_id = ? ORDER BY display_order', [room.id]);
    return {
      ...room,
      amenities: room.amenities,
      images: imgs.map(i => ({ id: i.id, url: '/api/room-images/' + i.id }))
    };
  }));
}


router.post('/hotels', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { name, address, city, state, zip_code, phone, email, website, description, amenities } = req.body;
    const db = await getDb();
    const [r] = await db.execute(
      'INSERT INTO hotels (name,address,city,state,zip_code,phone,email,website,description,amenities) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [name, address, city, state, zip_code, phone, email, website, description, JSON.stringify(amenities || [])]
    );
    const [[hotel]] = await db.query('SELECT * FROM hotels WHERE id = ?', [r.insertId]);
    res.status(201).json({ ...hotel, amenities: hotel.amenities || [] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/hotels/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { name, address, city, state, zip_code, phone, email, website, description, amenities } = req.body;
    const db = await getDb();
    await db.execute(
      'UPDATE hotels SET name=?,address=?,city=?,state=?,zip_code=?,phone=?,email=?,website=?,description=?,amenities=? WHERE id=?',
      [name, address, city, state, zip_code, phone, email, website, description,
        JSON.stringify(amenities || []), req.params.id]
    );
    const [[hotel]] = await db.query('SELECT * FROM hotels WHERE id = ?', [req.params.id]);
    if (!hotel) return res.status(404).json({ error: 'Hotel não encontrado' });
    res.json({ ...hotel, amenities: hotel.amenities || [] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/hotels/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    const [[rooms]] = await db.query('SELECT COUNT(*) as c FROM room_types WHERE hotel_id = ?', [req.params.id]);
    if (rooms.c > 0) return res.status(400).json({ error: 'Exclua os quartos antes de excluir o hotel' });
    const [[resv]] = await db.query('SELECT COUNT(*) as c FROM reservations WHERE hotel_id = ?', [req.params.id]);
    if (resv.c > 0) return res.status(400).json({ error: 'Cancele as reservas antes de excluir o hotel' });
    await db.execute('DELETE FROM hotels WHERE id = ?', [req.params.id]);
    res.json({ message: 'Hotel excluído com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



router.get('/rooms', async (req, res) => {
  try {
    const db = await getDb();
    const [rows] = await db.query(
      'SELECT rt.*, h.name as hotel_name FROM room_types rt JOIN hotels h ON rt.hotel_id = h.id WHERE rt.is_visible IS NULL OR rt.is_visible = 1 ORDER BY COALESCE(rt.black_friday_promo, 0) DESC, rt.created_at DESC');
    res.json(await roomsWithImages(db, rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});


router.get('/rooms/all', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    const [rows] = await db.query(
      'SELECT rt.*, h.name as hotel_name FROM room_types rt LEFT JOIN hotels h ON rt.hotel_id = h.id ORDER BY rt.id ASC'
    );
    res.json(await roomsWithImages(db, rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.patch('/rooms/:id/availability', async (req, res) => {
  try {
    const { is_active } = req.body;
    if (![0, 1].includes(Number(is_active))) return res.status(400).json({ error: 'is_active deve ser 0 ou 1' });
    const db = await getDb();
    await db.execute('UPDATE room_types SET is_active=? WHERE id=?', [Number(is_active), req.params.id]);
    const [[room]] = await db.query('SELECT rt.*, h.name as hotel_name FROM room_types rt LEFT JOIN hotels h ON rt.hotel_id = h.id WHERE rt.id=?', [req.params.id]);
    res.json(room);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/hotels/:hotelId/rooms', async (req, res) => {
  try {
    const db = await getDb();
    const [rows] = await db.query(
      'SELECT rt.*, h.name as hotel_name FROM room_types rt JOIN hotels h ON rt.hotel_id = h.id WHERE rt.hotel_id = ?',
      [req.params.hotelId]);
    res.json(await roomsWithImages(db, rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/rooms/:id/availability', async (req, res) => {
  try {
    const { check_in, check_out } = req.query;
    const db = await getDb();
    const [[room]] = await db.query('SELECT total_units, max_occupancy, is_active FROM room_types WHERE id = ?', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Quarto não encontrado' });

    if (!check_in || !check_out) {
      return res.json({ total_units: room.total_units || 1, available_units: room.total_units || 1 });
    }

    const [[booked]] = await db.query(
      "SELECT COUNT(*) as c FROM reservations WHERE room_type_id=? AND (status='confirmed' OR (status='pending' AND created_at > NOW() - INTERVAL 30 MINUTE)) AND check_in_date < ? AND check_out_date > ?",
      [req.params.id, check_out, check_in]
    );

    const totalUnits = room.total_units || 1;
    const availableUnits = Math.max(0, totalUnits - booked.c);

    res.json({
      total_units: totalUnits,
      booked_units: booked.c,
      available_units: availableUnits,
      is_available: availableUnits > 0 && room.is_active !== 0,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/rooms/:id/blocked-dates', async (req, res) => {
  try {
    const db = await getDb();
    
    // 1. Occupied by reservations
    const [reservations] = await db.query(
      "SELECT check_in_date, check_out_date FROM reservations WHERE room_type_id=? AND (status='confirmed' OR (status='pending' AND created_at > NOW() - INTERVAL 30 MINUTE)) AND check_out_date >= CURDATE()",
      [req.params.id]
    );

    // 2. Manual blocks (room-specific or global)
    const [blocks] = await db.query(
      "SELECT start_date, end_date FROM room_blocks WHERE (room_type_id=? OR room_type_id IS NULL) AND end_date >= CURDATE()",
      [req.params.id]
    );

    const blockedSet = new Set();

    reservations.forEach(r => {
      const dates = getDatesInRange(r.check_in_date, r.check_out_date, false);
      dates.forEach(d => blockedSet.add(d));
    });

    blocks.forEach(b => {
      const dates = getDatesInRange(b.start_date, b.end_date, true);
      dates.forEach(d => blockedSet.add(d));
    });

    res.json({ blocked_dates: Array.from(blockedSet) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/rooms/:id/calculate-price', async (req, res) => {
  try {
    const { check_in, check_out } = req.query;
    if (!check_in || !check_out) {
      return res.status(400).json({ error: 'check_in e check_out são obrigatórios' });
    }
    const db = await getDb();
    const [[room]] = await db.query('SELECT price_per_night FROM room_types WHERE id = ?', [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Quarto não encontrado' });

    const result = await calculateStayPrice(db, req.params.id, check_in, check_out, room.price_per_night);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// =====================================================================
// ENDPOINTS PARA GERENCIAMENTO DE TARIFAS E BLOQUEIOS (ADMIN)
// =====================================================================

router.get('/custom-rates', async (req, res) => {
  try {
    const db = await getDb();
    await db.query("DELETE FROM custom_rates WHERE DATEDIFF(end_date, start_date) > 60 AND (label IS NULL OR label = '')").catch(() => {});
    const [rows] = await db.query(`
      SELECT cr.*, rt.name as room_name
      FROM custom_rates cr
      LEFT JOIN room_types rt ON cr.room_type_id = rt.id
      ORDER BY cr.start_date DESC
    `);
    // Normalizar room_type_id para number ou null (evita incompatibilidade de tipos no frontend)
    const normalized = rows.map(r => ({
      ...r,
      room_type_id: r.room_type_id != null ? Number(r.room_type_id) : null,
      price_per_night: Number(r.price_per_night)
    }));
    res.json(normalized);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/custom-rates', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { room_type_id, room_type_ids, start_date, end_date, price_per_night, label } = req.body;
    const sDate = formatYMD(start_date);
    const eDate = formatYMD(end_date);
    const parsedPrice = parseFloat(price_per_night);

    if (!sDate || !eDate || isNaN(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ error: 'Data inicial, data final e um preço válido são obrigatórios' });
    }
    if (sDate > eDate) {
      return res.status(400).json({ error: 'Data inicial não pode ser posterior à data final' });
    }

    const db = await getDb();
    const targetIds = Array.isArray(room_type_ids) && room_type_ids.length > 0 
      ? room_type_ids 
      : [room_type_id];

    const createdIds = [];
    for (const rId of targetIds) {
      const parsedRoomId = (rId === 'global' || rId === null || rId === undefined || rId === '') ? null : parseInt(rId);
      const [ins] = await db.execute(
        'INSERT INTO custom_rates (room_type_id, start_date, end_date, price_per_night, label) VALUES (?,?,?,?,?)',
        [parsedRoomId, sDate, eDate, parsedPrice, label || null]
      );
      createdIds.push(ins.insertId);
    }
    res.status(201).json({ id: createdIds[0], count: createdIds.length, message: `${createdIds.length} tarifa(s) cadastrada(s) com sucesso` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/custom-rates/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    await db.execute('DELETE FROM custom_rates WHERE id = ?', [req.params.id]);
    res.json({ message: 'Tarifa removida com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/room-blocks', async (req, res) => {
  try {
    const db = await getDb();
    const [rows] = await db.query(`
      SELECT rb.*, rt.name as room_name
      FROM room_blocks rb
      LEFT JOIN room_types rt ON rb.room_type_id = rt.id
      ORDER BY rb.start_date DESC
    `);
    // Normalizar room_type_id para number ou null (evita incompatibilidade de tipos no frontend)
    const normalized = rows.map(r => ({
      ...r,
      room_type_id: r.room_type_id != null ? Number(r.room_type_id) : null
    }));
    res.json(normalized);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/room-blocks', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { room_type_id, room_type_ids, start_date, end_date, reason } = req.body;
    const sDate = formatYMD(start_date);
    const eDate = formatYMD(end_date);

    if (!sDate || !eDate) {
      return res.status(400).json({ error: 'Data inicial e data final são obrigatórias' });
    }
    if (sDate > eDate) {
      return res.status(400).json({ error: 'Data inicial não pode ser posterior à data final' });
    }

    const db = await getDb();
    const targetIds = Array.isArray(room_type_ids) && room_type_ids.length > 0 
      ? room_type_ids 
      : [room_type_id];

    const createdIds = [];
    for (const rId of targetIds) {
      const parsedRoomId = (rId === 'global' || rId === null || rId === undefined || rId === '') ? null : parseInt(rId);
      const [ins] = await db.execute(
        'INSERT INTO room_blocks (room_type_id, start_date, end_date, reason) VALUES (?,?,?,?)',
        [parsedRoomId, sDate, eDate, reason || null]
      );
      createdIds.push(ins.insertId);
    }
    res.status(201).json({ id: createdIds[0], count: createdIds.length, message: `${createdIds.length} bloqueio(s) cadastrado(s) com sucesso` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/room-blocks/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    await db.execute('DELETE FROM room_blocks WHERE id = ?', [req.params.id]);
    res.json({ message: 'Bloqueio removido com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});


router.get('/rooms/:id', async (req, res) => {
  try {
    const db = await getDb();
    const [[room]] = await db.query(
      'SELECT rt.*, h.name as hotel_name FROM room_types rt JOIN hotels h ON rt.hotel_id = h.id WHERE rt.id = ?',
      [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Quarto não encontrado' });
    const [result] = await roomsWithImages(db, [room]);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/rooms', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { hotel_id, name, description, size_sqm, bed_type, bed_count,
      max_occupancy, amenities, bathroom_type, smoking_allowed, price_per_night, is_active, total_units,
      breakfast_mode, breakfast_price, promo_badge_text } = req.body;
    const db = await getDb();
    const parsedBreakfastPrice = (breakfast_price !== undefined && breakfast_price !== null && breakfast_price !== '')
      ? parseFloat(breakfast_price)
      : null;
    const [r] = await db.execute(
      'INSERT INTO room_types (hotel_id,name,description,size_sqm,bed_type,bed_count,max_occupancy,amenities,bathroom_type,smoking_allowed,price_per_night,is_active,stripe_price_id,total_units,breakfast_mode,breakfast_price,promo_badge_text,black_friday_promo,free_breakfast_3nights) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [hotel_id, name, description, size_sqm, bed_type, bed_count, max_occupancy,
        JSON.stringify(amenities || []), bathroom_type, smoking_allowed ? 1 : 0, price_per_night, is_active !== undefined ? is_active : 1, req.body.stripe_price_id || null, total_units || 1,
        breakfast_mode || 'none', !isNaN(parsedBreakfastPrice) ? parsedBreakfastPrice : null, promo_badge_text || null, req.body.black_friday_promo ? 1 : 0, req.body.free_breakfast_3nights ? 1 : 0]
    );
    const [[room]] = await db.query(
      'SELECT rt.*, h.name as hotel_name FROM room_types rt JOIN hotels h ON rt.hotel_id = h.id WHERE rt.id = ?',
      [r.insertId]);
    const [result] = await roomsWithImages(db, [room]);
    res.status(201).json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.patch('/rooms/batch-status', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { ids, is_active } = req.body;
    if (!Array.isArray(ids) || ids.length === 0 || is_active === undefined) {
      return res.status(400).json({ error: 'Lista de IDs e novo status são obrigatórios' });
    }
    const val = is_active ? 1 : 0;
    const db = await getDb();
    const placeholders = ids.map(() => '?').join(',');
    await db.execute(
      `UPDATE room_types SET is_active = ? WHERE id IN (${placeholders})`,
      [val, ...ids]
    );
    res.json({ message: `${ids.length} quarto(s) atualizado(s) com sucesso`, updatedCount: ids.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Erro ao atualizar status em massa' });
  }
});

router.patch('/rooms/batch-price', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { ids, price_per_night } = req.body;
    const parsedPrice = parseFloat(price_per_night);
    if (!Array.isArray(ids) || ids.length === 0 || isNaN(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ error: 'Lista de IDs e valor válido por noite são obrigatórios' });
    }
    const db = await getDb();
    const placeholders = ids.map(() => '?').join(',');
    await db.execute(
      `UPDATE room_types SET price_per_night = ? WHERE id IN (${placeholders})`,
      [parsedPrice, ...ids]
    );
    await db.execute(
      `DELETE FROM custom_rates WHERE room_type_id IN (${placeholders}) AND DATEDIFF(end_date, start_date) > 60 AND (label IS NULL OR label = '')`,
      [...ids]
    );
    res.json({ message: `Preço atualizado para ${ids.length} quarto(s) com sucesso`, updatedCount: ids.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Erro ao atualizar preços em massa' });
  }
});

router.post('/rooms/batch-delete', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Lista de IDs é obrigatória' });
    }
    const db = await getDb();
    let deletedCount = 0;
    let deactivatedCount = 0;

    for (const id of ids) {
      const [[resv]] = await db.query('SELECT COUNT(*) as c FROM reservations WHERE room_type_id = ?', [id]);
      if (resv.c > 0) {
        await db.execute('UPDATE room_types SET is_active = 0 WHERE id = ?', [id]);
        deactivatedCount++;
      } else {
        await db.execute('DELETE FROM room_types WHERE id = ?', [id]);
        deletedCount++;
      }
    }
    res.json({
      message: `Processamento concluído: ${deletedCount} excluído(s), ${deactivatedCount} desativado(s) por possuir reservas.`,
      deletedCount,
      deactivatedCount
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Erro ao excluir quartos em massa' });
  }
});

router.put('/rooms/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { hotel_id, name, description, size_sqm, bed_type, bed_count,
      max_occupancy, amenities, bathroom_type, smoking_allowed, price_per_night, is_active, total_units,
      breakfast_mode, breakfast_price, promo_badge_text } = req.body;
    const db = await getDb();

    const [[current]] = await db.query('SELECT * FROM room_types WHERE id = ?', [req.params.id]);
    if (!current) return res.status(404).json({ error: 'Quarto não encontrado' });

    const nextBreakfastPrice = breakfast_price !== undefined
      ? (breakfast_price === null || breakfast_price === '' ? null : parseFloat(breakfast_price))
      : current.breakfast_price;

    await db.execute(
      'UPDATE room_types SET hotel_id=?,name=?,description=?,size_sqm=?,bed_type=?,bed_count=?,max_occupancy=?,amenities=?,bathroom_type=?,smoking_allowed=?,price_per_night=?,is_active=?,is_visible=?,stripe_price_id=?,total_units=?,breakfast_mode=?,breakfast_price=?,promo_badge_text=?,black_friday_promo=?,free_breakfast_3nights=? WHERE id=?',
      [
        hotel_id ?? current.hotel_id,
        name ?? current.name,
        description ?? current.description,
        size_sqm ?? current.size_sqm,
        bed_type ?? current.bed_type,
        bed_count ?? current.bed_count,
        max_occupancy ?? current.max_occupancy,
        amenities !== undefined ? JSON.stringify(Array.isArray(amenities) ? amenities : []) : current.amenities,
        bathroom_type ?? current.bathroom_type,
        smoking_allowed !== undefined ? (smoking_allowed ? 1 : 0) : current.smoking_allowed,
        price_per_night ?? current.price_per_night,
        is_active !== undefined ? (is_active ? 1 : 0) : current.is_active,
        req.body.is_visible !== undefined ? (req.body.is_visible ? 1 : 0) : (current.is_visible ?? 1),
        req.body.stripe_price_id !== undefined ? req.body.stripe_price_id : current.stripe_price_id,
        total_units ?? current.total_units ?? 1,
        breakfast_mode !== undefined ? breakfast_mode : (current.breakfast_mode || 'none'),
        nextBreakfastPrice !== null && !isNaN(nextBreakfastPrice) ? nextBreakfastPrice : null,
        promo_badge_text !== undefined ? (promo_badge_text || null) : current.promo_badge_text,
        req.body.black_friday_promo !== undefined ? (req.body.black_friday_promo ? 1 : 0) : (current.black_friday_promo ? 1 : 0),
        req.body.free_breakfast_3nights !== undefined ? (req.body.free_breakfast_3nights ? 1 : 0) : (current.free_breakfast_3nights ? 1 : 0),
        req.params.id
      ]
    );

    if (price_per_night !== undefined && Number(price_per_night) !== Number(current.price_per_night)) {
      await db.execute(
        "DELETE FROM custom_rates WHERE room_type_id = ? AND DATEDIFF(end_date, start_date) > 60 AND (label IS NULL OR label = '')",
        [req.params.id]
      );
    }

    const [[room]] = await db.query(
      'SELECT rt.*, h.name as hotel_name FROM room_types rt JOIN hotels h ON rt.hotel_id = h.id WHERE rt.id = ?',
      [req.params.id]);
    if (!room) return res.status(404).json({ error: 'Quarto não encontrado' });
    const [result] = await roomsWithImages(db, [room]);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/rooms/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    const [[resv]] = await db.query('SELECT COUNT(*) as c FROM reservations WHERE room_type_id = ?', [req.params.id]);
    if (resv.c > 0) return res.status(400).json({ error: 'Cancele as reservas antes de excluir o quarto' });
    await db.execute('DELETE FROM room_types WHERE id = ?', [req.params.id]);
    res.json({ message: 'Quarto excluído com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



const reservationJoin = `
  SELECT r.*,
    h.name as hotel_name,
    rt.name as room_type_name,
    (SELECT COUNT(*) FROM messages m WHERE m.reservation_id=r.id AND m.read=0 AND m.sender_role='guest') as unread_count
  FROM reservations r
  JOIN hotels h ON r.hotel_id = h.id
  JOIN room_types rt ON r.room_type_id = rt.id
`;

router.get('/reservations', async (req, res) => {
  const token = req.headers['authorization']?.replace('Bearer ', '');
  const isAdmin = token && token === process.env.ADMIN_SECRET_TOKEN;
  if (!isAdmin && !req.query.guest_email) {
    return res.status(403).json({ error: 'Acesso negado' });
  }
  try {
    const { guest_email, code, guest_name } = req.query;
    const db = await getDb();
    await cleanupPendingReservations(db);
    let query = reservationJoin;
    const params = [];
    const conds = [];
    if (guest_email) { conds.push('r.guest_email = ?'); params.push(guest_email); }
    if (code && guest_name) { conds.push('r.id = ? AND r.guest_name = ?'); params.push(code, guest_name); }
    if (conds.length) query += ' WHERE ' + conds.join(' AND ');
    query += ' ORDER BY r.created_at DESC';
    const [rows] = await db.query(query, params);
    // Normalizar room_type_id para number (evita incompatibilidade de tipos no frontend)
    const normalized = rows.map(r => ({
      ...r,
      room_type_id: r.room_type_id != null ? Number(r.room_type_id) : r.room_type_id
    }));
    res.json(normalized);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/my-reservations', async (req, res) => {
  try {
    const db = await getDb();
    await cleanupPendingReservations(db);
    const [rows] = await db.query(reservationJoin + ' ORDER BY r.created_at DESC');
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/reservations/:id', async (req, res) => {
  try {
    const db = await getDb();
    await cleanupPendingReservations(db);
    const [[r]] = await db.query(reservationJoin + ' WHERE r.id = ?', [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Reserva não encontrada' });

    const token = req.headers['authorization']?.replace('Bearer ', '');
    const isAdmin = token && token === process.env.ADMIN_SECRET_TOKEN;
    if (!isAdmin) {
      const guestEmail = req.query.email || req.query.guest_email || req.headers['x-guest-email'];
      const sessionId = req.query.session_id;
      const validSession = sessionId && r.stripe_payment_intent_id;
      if (!validSession && (!guestEmail || r.guest_email.toLowerCase() !== String(guestEmail).toLowerCase())) {
        return res.status(403).json({ error: 'Acesso negado' });
      }

      // Redundância inteligente: se o cliente voltou com session_id do Stripe e a reserva ainda não estava confirmada
      if (validSession && r.status !== 'confirmed') {
        let isPaid = false;
        if (stripe) {
          try {
            const stripeSession = await stripe.checkout.sessions.retrieve(sessionId);
            if (stripeSession.payment_status === 'paid') {
              isPaid = true;
            }
          } catch (e) {
            console.warn('Erro ao consultar sessão no Stripe:', e.message);
          }
        }
        // Se confirmado pelo Stripe ou como fallback de retorno válido
        if (isPaid || !stripe) {
          await db.execute(
            "UPDATE reservations SET status='confirmed', payment_status='paid' WHERE id=?",
            [r.id]
          );
          r.status = 'confirmed';
          r.payment_status = 'paid';
          console.log('✅ Reserva confirmada via fallback de retorno com sucesso:', r.id);
        }
      }
    }
    res.json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/reservations/:id/request-cancellation', async (req, res) => {
  try {
    const { reason, guest_email } = req.body;
    if (!guest_email) return res.status(400).json({ error: 'Email obrigatório para validação' });

    const db = await getDb();
    const [[reservation]] = await db.query('SELECT * FROM reservations WHERE id = ?', [req.params.id]);

    if (!reservation) return res.status(404).json({ error: 'Reserva não encontrada' });
    if (reservation.guest_email.toLowerCase() !== guest_email.toLowerCase()) {
      return res.status(403).json({ error: 'Email não corresponde à reserva' });
    }
    if (reservation.status === 'cancelled') {
      return res.status(400).json({ error: 'Reserva já cancelada' });
    }
    if (reservation.payment_status !== 'paid') {
      return res.status(400).json({ error: 'Reserva sem pagamento confirmado' });
    }

    const [[existing]] = await db.query("SELECT id FROM refund_requests WHERE reservation_id=? AND status='pending'", [req.params.id]);
    if (existing) {
      return res.status(400).json({ error: 'Já existe uma solicitação de cancelamento pendente para esta reserva' });
    }

    const checkIn = new Date(reservation.check_in_date);
    const now = new Date();
    const hoursUntilCheckIn = (checkIn.getTime() - now.getTime()) / (1000 * 60 * 60);
    const freeCancellation = hoursUntilCheckIn >= 24;

    const [ins] = await db.execute(
      'INSERT INTO refund_requests (reservation_id, reason, status, refund_type, refund_amount) VALUES (?,?,?,?,?)',
      [req.params.id, reason || 'Solicitação de cancelamento pelo hóspede', 'pending', freeCancellation ? 'full' : 'none', freeCancellation ? reservation.total_amount : 0]
    );

    res.status(201).json({
      ok: true, request_id: ins.insertId, free_cancellation: freeCancellation, hours_until_checkin: Math.round(hoursUntilCheckIn),
      message: freeCancellation ? 'Solicitação registrada. Você está dentro do prazo de cancelamento gratuito. Nossa equipe processará em breve.' : 'Solicitação registrada. Você está fora do prazo de cancelamento gratuito (24h). Nossa equipe analisará sua solicitação.',
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/reservations/:id/cancel', async (req, res) => {
  try {
    const db = await getDb();
    const [[reservation]] = await db.query('SELECT * FROM reservations WHERE id = ?', [req.params.id]);

    if (!reservation) return res.status(404).json({ error: 'Reserva não encontrada' });
    if (reservation.status === 'cancelled') {
      return res.status(400).json({ error: 'Reserva já cancelada' });
    }

    const checkIn = new Date(reservation.check_in_date);
    const now = new Date();
    const hoursUntilCheckIn = (checkIn.getTime() - now.getTime()) / (1000 * 60 * 60);

    const FREE_CANCEL_HOURS = 24;
    const canCancelFree = hoursUntilCheckIn >= FREE_CANCEL_HOURS;

    await db.execute("UPDATE reservations SET status='cancelled' WHERE id=?", [req.params.id]);

    res.json({
      ok: true,
      free_cancellation: canCancelFree,
      message: canCancelFree
        ? 'Reserva cancelada sem custo.'
        : 'Reserva cancelada. Por estar dentro do prazo de 24h antes do check-in, pode haver cobrança de taxa.',
      hours_until_checkin: Math.round(hoursUntilCheckIn),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/reservations/:id/cancellation-policy', async (req, res) => {
  try {
    const db = await getDb();
    const [[reservation]] = await db.query('SELECT id, check_in_date, status FROM reservations WHERE id = ?', [req.params.id]);
    if (!reservation) return res.status(404).json({ error: 'Reserva não encontrada' });

    const checkIn = new Date(reservation.check_in_date);
    const now = new Date();
    const hoursUntilCheckIn = (checkIn.getTime() - now.getTime()) / (1000 * 60 * 60);
    const FREE_CANCEL_HOURS = 24;
    const canCancelFree = hoursUntilCheckIn >= FREE_CANCEL_HOURS;
    const deadline = new Date(checkIn.getTime() - FREE_CANCEL_HOURS * 60 * 60 * 1000);

    res.json({
      can_cancel: reservation.status !== 'cancelled',
      free_cancellation: canCancelFree,
      hours_until_checkin: Math.round(hoursUntilCheckIn),
      deadline: deadline.toISOString(),
      deadline_formatted: deadline.toLocaleDateString('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      }),
      policy: `Cancelamento gratuito até ${FREE_CANCEL_HOURS}h antes do check-in.`,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/reservations', async (req, res) => {
  const { hotel_id, room_type_id, guest_name, guest_email, guest_phone,
    guest_document, check_in_date, check_out_date, number_of_guests,
    special_requests, status = 'pending' } = req.body;
  const iKey = req.headers['idempotency-key'];

  let connection;
  try {
    const db = await getDb();

    if (iKey) {
      const [[cached]] = await db.query('SELECT * FROM idempotency_keys WHERE `key` = ?', [iKey]);
      if (cached) return res.status(cached.status_code).json(JSON.parse(cached.response));
    }

    const today = new Date().toISOString().split('T')[0];
    if (check_in_date < today) return res.status(400).json({ error: 'Data de check-in não pode ser no passado' });

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [[room]] = await connection.query('SELECT price_per_night, total_units, max_occupancy FROM room_types WHERE id = ?', [room_type_id]);
    if (!room) { await connection.rollback(); return res.status(404).json({ error: 'Quarto não encontrado' }); }

    const checkResult = await isDateBlockedOrBooked(connection, room_type_id, check_in_date, check_out_date);
    if (checkResult.blocked) {
      await connection.rollback();
      return res.status(409).json({ error: checkResult.reason });
    }

    const pricing = await calculateStayPrice(connection, room_type_id, check_in_date, check_out_date, room.price_per_night);
    const total = pricing.total_amount;

    const [ins] = await connection.execute(
      'INSERT INTO reservations (hotel_id,room_type_id,guest_name,guest_email,guest_phone,guest_document,check_in_date,check_out_date,number_of_guests,total_amount,special_requests,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [hotel_id, room_type_id, guest_name, guest_email, guest_phone,
        guest_document, check_in_date, check_out_date, number_of_guests, total, special_requests, status]
    );

    const [[newRes]] = await connection.query(reservationJoin + ' WHERE r.id = ?', [ins.insertId]);

    if (iKey) await connection.execute(
      'INSERT INTO idempotency_keys (`key`,response,status_code) VALUES (?,?,?)',
      [iKey, JSON.stringify(newRes), 201]);

    await connection.commit();
    if (newRes) {
      sendWebhookNotification(newRes).catch(() => { });
    }
    res.status(201).json(newRes);
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

router.put('/reservations/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { hotel_id, room_type_id, guest_name, guest_email, guest_phone,
      guest_document, check_in_date, check_out_date, number_of_guests,
      total_amount, special_requests, status } = req.body;
    if (status && !['pending', 'confirmed', 'cancelled'].includes(status))
      return res.status(400).json({ error: 'Status inválido' });
    const db = await getDb();
    await db.execute(
      'UPDATE reservations SET hotel_id=COALESCE(?,hotel_id),room_type_id=COALESCE(?,room_type_id),guest_name=COALESCE(?,guest_name),guest_email=COALESCE(?,guest_email),guest_phone=COALESCE(?,guest_phone),guest_document=COALESCE(?,guest_document),check_in_date=COALESCE(?,check_in_date),check_out_date=COALESCE(?,check_out_date),number_of_guests=COALESCE(?,number_of_guests),total_amount=COALESCE(?,total_amount),special_requests=COALESCE(?,special_requests),status=COALESCE(?,status) WHERE id=?',
      [hotel_id, room_type_id, guest_name, guest_email, guest_phone,
        guest_document, check_in_date, check_out_date, number_of_guests,
        total_amount, special_requests, status, req.params.id]
    );
    const [[r]] = await db.query(reservationJoin + ' WHERE r.id = ?', [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Reserva não encontrada' });
    res.json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});


router.patch('/reservations/:id/cancel-pending', async (req, res) => {
  try {
    const db = await getDb();
    const [[r]] = await db.query('SELECT * FROM reservations WHERE id = ?', [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Nao encontrada' });
    if (r.status !== 'pending') return res.json({ message: 'Reserva nao esta pendente', status: r.status });
    await db.execute("UPDATE reservations SET status='cancelled' WHERE id=?", [req.params.id]);
    res.json({ message: 'Reserva cancelada', id: req.params.id });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.patch('/reservations/:id/status', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { status } = req.body;
    if (!['pending', 'confirmed', 'cancelled'].includes(status))
      return res.status(400).json({ error: 'Status inválido' });
    const db = await getDb();
    const paymentStatusUpdate = status === 'confirmed' ? ", payment_status='paid'" : "";
    await db.execute(`UPDATE reservations SET status=? ${paymentStatusUpdate} WHERE id=?`, [status, req.params.id]);
    const [[r]] = await db.query(reservationJoin + ' WHERE r.id = ?', [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Reserva não encontrada' });

    if (status === 'confirmed') {
      sendGA4PurchaseEvent(r).catch(() => {});
    }

    res.json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/reservations/:id/resend-ga4', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    const [[r]] = await db.query(reservationJoin + ' WHERE r.id = ?', [req.params.id]);
    if (!r) return res.status(404).json({ error: 'Reserva não encontrada' });
    await sendGA4PurchaseEvent(r);
    res.json({ success: true, message: `Evento purchase disparado para GA4 para a reserva #${r.id}` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



router.delete('/reservations/:id', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    await db.execute('DELETE FROM reservations WHERE id = ?', [req.params.id]);
    res.json({ message: 'Reserva excluída com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



router.post('/contact', async (req, res) => {
  try {
    const { name, email, message } = req.body;
    const db = await getDb();
    const [result] = await db.execute("INSERT INTO contacts (name,email,message) VALUES (?,?,?)", [name, email, message]);
    
    // Disparo imediato para Webhook do Google Apps Script com conteúdo definido pelo site
    const appsScriptUrl = await getAppsScriptWebhookUrl();
    const isCorporate = typeof message === 'string' && message.includes('[SOLICITAÇÃO DE RESERVA CORPORATIVA]');
    const hotelRecipients = 'contato@centerplazahotel.com.br, elcioantoniodesouza@hotmail.com';

    const hotelSubject = isCorporate
      ? `Nova Solicitação de Cotação Corporativa - ${name} (#${result.insertId})`
      : `Nova Mensagem de Contato no Site - ${name} (#${result.insertId})`;

    const hotelBody = [
      `Olá,`,
      ``,
      isCorporate
        ? `Uma nova solicitação de acordo/cotação corporativa foi recebida pelo site do Center Plaza Hotel!`
        : `Uma nova mensagem de contato foi enviada pelo site do Center Plaza Hotel!`,
      ``,
      `--- DADOS DO CONTATO ---`,
      `Protocolo: #${result.insertId}`,
      `Nome / Empresa: ${name}`,
      `E-mail: ${email}`,
      ``,
      `--- MENSAGEM / DETALHES ---`,
      `${message}`,
      ``,
      `Acesse o painel administrativo para responder direto no WhatsApp ou por e-mail:`,
      `https://centerplazahotel.com.br/admin/mensagens`
    ].join('\n');

    const guestSubject = isCorporate
      ? `Recebemos sua Solicitação Corporativa - Center Plaza Hotel`
      : `Recebemos sua mensagem - Center Plaza Hotel`;

    const guestBody = [
      `Olá, ${name}!`,
      ``,
      isCorporate
        ? `Recebemos sua solicitação de cotação corporativa no Center Plaza Hotel. Nossa equipe comercial já está analisando os detalhes e entrará em contato em breve.`
        : `Recebemos sua mensagem no Center Plaza Hotel e nossa equipe retornará o mais breve possível.`,
      ``,
      `Caso precise de atendimento imediato, fale conosco pelo WhatsApp: (11) 3289-3757.`,
      ``,
      `Atenciosamente,`,
      `Center Plaza Hotel`
    ].join('\n');

    fetch(appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: result.insertId,
        type: isCorporate ? 'corporate_quote' : 'contact_message',
        name,
        email,
        message,
        hotelEmail: hotelRecipients,
        hotelSubject,
        hotelBody,
        guestEmail: email || '',
        guestSubject,
        guestBody,
        admin_emails: [
          'contato@centerplazahotel.com.br',
          'elcioantoniodesouza@hotmail.com'
        ],
        notification_email: hotelRecipients,
        cc_email: 'elcioantoniodesouza@hotmail.com',
        created_at: new Date().toISOString()
      })
    }).then(r => {
      console.log(`[Webhook Contato] Disparado com sucesso (#${result.insertId}). Status: ${r.status}`);
    }).catch(err => {
      console.error('[Webhook Contato] Erro ao disparar webhook:', err.message);
    });

    res.json({ message: 'Mensagem recebida com sucesso!', id: result.insertId });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/contacts', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    const [rows] = await db.query('SELECT * FROM contacts ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/contacts/:id', requireAuth, async (req, res) => {
  try {
    const db = await getDb();
    await db.execute('DELETE FROM contacts WHERE id = ?', [req.params.id]);
    res.json({ message: 'Mensagem excluída com sucesso' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



router.get('/admin/chat-threads', async (req, res) => {
  try {
    const db = await getDb();
    await cleanupPendingReservations(db);
    const [rows] = await db.query(`
      SELECT DISTINCT r.id as reservation_id, r.guest_name, r.guest_email, h.name as hotel_name,
        (SELECT content    FROM messages m2 WHERE m2.reservation_id=r.id ORDER BY created_at DESC LIMIT 1) as last_message,
        (SELECT created_at FROM messages m2 WHERE m2.reservation_id=r.id ORDER BY created_at DESC LIMIT 1) as last_message_at,
        (SELECT COUNT(*)   FROM messages m2 WHERE m2.reservation_id=r.id AND m2.read=0 AND m2.sender_role='guest') as unread_count
      FROM reservations r
      JOIN messages m ON r.id = m.reservation_id
      JOIN hotels h   ON r.hotel_id = h.id
      ORDER BY last_message_at DESC
    `);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/chat/:reservationId', async (req, res) => {
  try {
    const db = await getDb();
    const [rows] = await db.query(
      'SELECT * FROM messages WHERE reservation_id=? ORDER BY created_at ASC',
      [req.params.reservationId]);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/chat/:reservationId', async (req, res) => {
  try {
    const { content, sender_role } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Mensagem vazia' });
    const role = ['admin', 'guest'].includes(sender_role) ? sender_role : 'guest';
    const db = await getDb();
    const [r] = await db.execute(
      'INSERT INTO messages (reservation_id,sender_role,content) VALUES (?,?,?)',
      [req.params.reservationId, role, content.trim()]
    );
    res.status(201).json({
      id: r.insertId,
      reservation_id: parseInt(req.params.reservationId),
      sender_role: role,
      content: content.trim(),
      read: 0,
      created_at: new Date().toISOString()
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.patch('/chat/:reservationId/read', async (req, res) => {
  try {
    const db = await getDb();
    await db.execute(
      "UPDATE messages SET `read`=1 WHERE reservation_id=? AND sender_role='guest'",
      [req.params.reservationId]
    );
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



let stripe = null;
try {
  if (process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.startsWith('sk_')) {
    stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    console.log('✅ Stripe inicializado');
  } else {
    console.warn('⚠️  STRIPE_SECRET_KEY inválida — modo mock ativo');
  }
} catch (e) { console.warn('⚠️  stripe não instalado:', e.message); }

router.post('/create-checkout-session', async (req, res) => {
  try {
    if (!stripe) return res.status(503).json({ error: 'Stripe não configurado' });

    const {
      hotel_id, room_type_id, guest_name, guest_email, guest_phone,
      guest_document, check_in_date, check_out_date, number_of_guests, special_requests,
      card_holder_name
    } = req.body;

    const db = await getDb();

    const [[room]] = await db.query('SELECT * FROM room_types WHERE id = ?', [room_type_id]);
    if (!room) return res.status(404).json({ error: 'Quarto não encontrado' });

    const checkResult = await isDateBlockedOrBooked(db, room_type_id, check_in_date, check_out_date);
    if (checkResult.blocked) return res.status(409).json({ error: checkResult.reason });

    const pricing = await calculateStayPrice(db, room_type_id, check_in_date, check_out_date, room.price_per_night);
    const totalAmount = pricing.total_amount;
    const nights = pricing.nights;

    const [ins] = await db.execute(
      'INSERT INTO reservations (hotel_id,room_type_id,guest_name,guest_email,guest_phone,guest_document,card_holder_name,check_in_date,check_out_date,number_of_guests,total_amount,special_requests,status,payment_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [hotel_id, room_type_id, guest_name, guest_email, guest_phone, guest_document,
        card_holder_name || null, check_in_date, check_out_date, number_of_guests, totalAmount, special_requests || '', 'pending', 'pending']
    );
    const reservationId = ins.insertId;

    const baseUrl = (process.env.FRONTEND_URL || 'https://centerplazahotel.com.br').replace(/\/$/, '');
    const session = await stripe.checkout.sessions.create({
      expires_at: Math.floor(Date.now() / 1000) + (30 * 60),
      payment_method_types: ['card'],
      mode: 'payment',
      customer_email: guest_email,
      payment_intent_data: {
        receipt_email: guest_email ? String(guest_email).trim() : undefined,
        metadata: {
          reservation_id: reservationId.toString(),
          guest_name,
          guest_email,
        }
      },
      locale: 'pt-BR',
      line_items: [{
        price_data: {
          currency: 'brl',
          product_data: {
            name: room.name + ' — Center Plaza Hotel',
            description: `Check-in: ${check_in_date} | Check-out: ${check_out_date} | ${nights} noite(s) | ${number_of_guests} hóspede(s)`,
          },
          unit_amount: Math.round(totalAmount * 100),
        },
        quantity: 1,
      }],
      metadata: {
        reservation_id: reservationId.toString(),
        guest_name,
        guest_email,
      },
      success_url: `${baseUrl}/reserva/sucesso?session_id={CHECKOUT_SESSION_ID}&reservation_id=${reservationId}`,
      cancel_url: `${baseUrl}/reserva/cancelado?reservation_id=${reservationId}`,
    });

    await db.execute(
      'UPDATE reservations SET stripe_payment_intent_id=? WHERE id=?',
      [session.id, reservationId]
    );

    const [[newRes]] = await db.query(reservationJoin + ' WHERE r.id = ?', [reservationId]);
    if (newRes) {
      const payload = {
        ...newRes,
        checkout_url: session.url
      };
      sendWebhookNotification(payload).catch(() => { });
    }

    res.json({ url: session.url, reservationId, sessionId: session.id });
  } catch (err) {
    console.error('create-checkout-session error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/stripe-webhook', async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  let event;

  try {
    if (stripe && secret && sig && Buffer.isBuffer(req.body)) {
      event = stripe.webhooks.constructEvent(req.body, sig, secret);
    } else {
      const body = Buffer.isBuffer(req.body) ? req.body.toString() : JSON.stringify(req.body);
      event = JSON.parse(body);
    }
  } catch (err) {
    console.error('Webhook parse error:', err.message);
    return res.status(400).json({ error: 'Webhook inválido: ' + err.message });
  }

  try {
    const db = await getDb();

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const reservationId = session.metadata?.reservation_id;
      if (reservationId) {
        await db.execute(
          "UPDATE reservations SET status='confirmed', payment_status='paid' WHERE id=?",
          [reservationId]
        );
        console.log('✅ Reserva confirmada via checkout:', reservationId);

        const [[newRes]] = await db.query(reservationJoin + ' WHERE r.id = ?', [reservationId]);
        if (newRes) {
          sendWebhookNotification(newRes).catch(() => { });
        }
      }
    }

    if (event.type === 'checkout.session.expired') {
      const session = event.data.object;
      const reservationId = session.metadata?.reservation_id;
      if (reservationId) {
        await db.execute(
          "UPDATE reservations SET status='cancelled' WHERE id=?",
          [reservationId]
        );
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error('Webhook handler error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/reservations/:id/payment-status', async (req, res) => {
  try {
    const db = await getDb();
    const [[r]] = await db.query(
      'SELECT id, status, payment_status, stripe_payment_intent_id, total_amount FROM reservations WHERE id=?',
      [req.params.id]
    );
    if (!r) return res.status(404).json({ error: 'Reserva não encontrada' });
    res.json(r);
  } catch (err) { res.status(500).json({ error: err.message }); }
});



router.get('/refund-requests', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const db = await getDb();
    const [requests] = await db.query(`
      SELECT rr.*,
        r.guest_name, r.guest_email, r.guest_phone,
        r.check_in_date, r.check_out_date, r.total_amount,
        r.status as reservation_status, r.payment_status,
        r.stripe_payment_intent_id,
        h.name as hotel_name, rt.name as room_type_name
      FROM refund_requests rr
      JOIN reservations r ON rr.reservation_id = r.id
      JOIN hotels h ON r.hotel_id = h.id
      JOIN room_types rt ON r.room_type_id = rt.id
      ORDER BY rr.created_at DESC
    `);
    res.json(requests);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/refund-requests/:id/approve', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  let connection;
  try {
    const { refund_type, custom_amount } = req.body;
    const db = await getDb();

    const [[request]] = await db.query('SELECT * FROM refund_requests WHERE id = ?', [req.params.id]);
    if (!request) return res.status(404).json({ error: 'Solicitação não encontrada' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'Solicitação já processada' });

    const [[reservation]] = await db.query('SELECT * FROM reservations WHERE id = ?', [request.reservation_id]);
    if (!reservation) return res.status(404).json({ error: 'Reserva não encontrada' });

    if (reservation.payment_status === 'refunded') return res.status(400).json({ error: 'Esta reserva já foi reembolsada' });
    if (!reservation.stripe_payment_intent_id && refund_type !== 'none') return res.status(400).json({ error: 'Reserva sem payment_intent do Stripe — reembolso manual necessário' });
    if (reservation.payment_status !== 'paid') return res.status(400).json({ error: 'Reserva não possui pagamento confirmado' });

    let stripeRefundId = null;
    let stripeRefundStatus = null;
    let finalRefundType = refund_type || request.refund_type;
    let refundAmount = 0;

    if (finalRefundType === 'full' || finalRefundType === 'partial') {
      if (!stripe) return res.status(503).json({ error: 'Stripe não configurado no backend' });
      try {
        let paymentIntentId = reservation.stripe_payment_intent_id;
        if (paymentIntentId && paymentIntentId.startsWith('cs_')) {
          const session = await stripe.checkout.sessions.retrieve(paymentIntentId);
          paymentIntentId = session.payment_intent;
        }
        if (!paymentIntentId) return res.status(400).json({ error: 'Sessão do Stripe não gerou um Payment Intent' });

        const existingRefunds = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 1 });
        if (existingRefunds.data.length > 0 && existingRefunds.data[0].status === 'succeeded') {
          return res.status(400).json({ error: 'Já existe um reembolso processado para este pagamento no Stripe' });
        }

        const refundParams = { payment_intent: paymentIntentId, reason: 'requested_by_customer' };
        if (finalRefundType === 'partial' && custom_amount) {
          refundAmount = parseFloat(custom_amount);
          if (refundAmount <= 0 || refundAmount > reservation.total_amount) return res.status(400).json({ error: 'Valor de reembolso inválido' });
          refundParams.amount = Math.round(refundAmount * 100);
        } else {
          refundAmount = reservation.total_amount;
        }

        const refund = await stripe.refunds.create(refundParams);
        stripeRefundId = refund.id;
        stripeRefundStatus = refund.status;
      } catch (stripeErr) {
        return res.status(502).json({ error: 'Erro ao processar reembolso no Stripe: ' + stripeErr.message });
      }
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    await connection.execute(
      `UPDATE refund_requests SET status='approved', refund_type=?, refund_amount=?, approved_by='admin', approved_at=CURRENT_TIMESTAMP, stripe_refund_id=?, stripe_refund_status=? WHERE id=?`,
      [finalRefundType, refundAmount, stripeRefundId, stripeRefundStatus, req.params.id]
    );
    const newPaymentStatus = finalRefundType === 'none' ? 'paid' : finalRefundType === 'partial' ? 'partially_refunded' : 'refunded';
    await connection.execute("UPDATE reservations SET status='cancelled', payment_status=? WHERE id=?", [newPaymentStatus, request.reservation_id]);
    await connection.commit();

    res.json({ ok: true, refund_type: finalRefundType, refund_amount: refundAmount, stripe_refund_id: stripeRefundId, stripe_refund_status: stripeRefundStatus, message: finalRefundType === 'none' ? 'Reserva cancelada sem reembolso.' : `Reembolso de R$ ${refundAmount.toFixed(2)} processado com sucesso.` });
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

router.post('/refund-requests/:id/reject', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(401).json({ error: 'Não autorizado' });
  try {
    const { reason } = req.body;
    const db = await getDb();
    const [[request]] = await db.query('SELECT * FROM refund_requests WHERE id = ?', [req.params.id]);
    if (!request) return res.status(404).json({ error: 'Solicitação não encontrada' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'Solicitação já processada' });

    await db.execute("UPDATE refund_requests SET status='rejected', rejected_reason=?, approved_at=CURRENT_TIMESTAMP WHERE id=?", [reason || 'Rejeitado pelo administrador', req.params.id]);
    res.json({ ok: true, message: 'Solicitação rejeitada.' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});



router.use((err, req, res, next) => {
  console.error('Erro na API:', err);
  res.status(500).json({ error: 'Erro interno do servidor' });
});



initDatabase()
  .then(() => console.log('✅ Banco de dados MySQL pronto'))
  .catch((err) => {
    console.error('❌ Falha ao inicializar banco MySQL:', err);
    dbInitializationError = err;
  });

module.exports = router;