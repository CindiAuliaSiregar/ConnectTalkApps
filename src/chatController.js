// src/chatController.js (VERSI LENGKAP - PERBAIKAN FINAL)
const db = require('./db');

// --- Fungsi 1: Cari atau Buat Chat ---
exports.findOrCreatePrivateChat = async (req, res) => {
  const ownerUserId = req.user.userId;
  const { contactUserId } = req.body;

  if (!contactUserId) {
    return res.status(400).json({ message: 'contactUserId diperlukan' });
  }

  try {
    const findChatQuery = `
      SELECT p1.chat_id
      FROM chat_participants p1
      JOIN chat_participants p2 ON p1.chat_id = p2.chat_id
      JOIN chats c ON c.id = p1.chat_id
      WHERE
        p1.user_id = $1 AND 
        p2.user_id = $2 AND 
        c.is_group = false
    `;
    
    let chat = await db.query(findChatQuery, [ownerUserId, contactUserId]);

    if (chat.rows.length > 0) {
      console.log("Chat privat sudah ada, chat_id:", chat.rows[0].chat_id);
      return res.status(200).json({ chat_id: chat.rows[0].chat_id });
    } else {
      console.log("Chat privat tidak ditemukan, membuat yang baru...");
      const newChat = await db.query("INSERT INTO chats (is_group) VALUES (false) RETURNING id", []);
      const newChatId = newChat.rows[0].id;
      await db.query("INSERT INTO chat_participants (user_id, chat_id) VALUES ($1, $2), ($3, $4)", [ownerUserId, newChatId, contactUserId, newChatId]);
      console.log("Chat baru dibuat, chat_id:", newChatId);
      return res.status(201).json({ chat_id: newChatId });
    }
  } catch (err) {
    console.error("Error di findOrCreatePrivateChat:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};

// --- Fungsi 2: Ambil Riwayat Pesan ---
exports.getChatMessages = async (req, res) => {
  const { chatId } = req.params;
  const userId = req.user.userId;

  try {
    const check = await db.query("SELECT * FROM chat_participants WHERE chat_id=$1 AND user_id=$2", [chatId, userId]);
    if (check.rows.length===0) return res.status(403).json({message:'Akses ditolak'});

    // QUERY UPDATE: 
    // 1. Join ke tabel messages lagi (m2) untuk ambil konten reply
    // 2. Cek array deleted_for
    const messages = await db.query(`
      SELECT 
         m.id, m.content, m.type, m.is_read, m.is_delivered, m.created_at, m.sender_id,
         m.is_deleted, m.deleted_by,
         m.reply_to_id,
         r.content as reply_content, -- Isi pesan yang dibalas
         r_user.username as reply_username, -- Nama pengirim pesan yang dibalas
         u.username 
       FROM messages m
       JOIN users u ON m.sender_id = u.id
       LEFT JOIN messages r ON m.reply_to_id = r.id -- Join Self untuk Reply
       LEFT JOIN users r_user ON r.sender_id = r_user.id
       WHERE m.chat_id = $1 
       AND NOT ($2 = ANY(m.deleted_for)) -- JANGAN TAMPILKAN jika ID saya ada di deleted_for
       ORDER BY m.created_at ASC`,
      [chatId, userId]
    );

    res.status(200).json(messages.rows);
  } catch (err) { res.status(500).json({ message: "Error" }); }
};


// --- Fungsi 3: Ambil Detail Lawan Bicara (INI KUNCINYA) ---
exports.getChatDetails = async (req, res) => {
  const { chatId } = req.params;
  const userId = req.user.userId; // ID pengguna yang sedang login (si penerima)

  try {
    // Query untuk mencari info pengguna LAIN (BUKAN '!=') di chat ini
    const query = `
      SELECT u.id, u.username, u.custom_id, u.profile_pic_url
      FROM chat_participants cp
      JOIN users u ON cp.user_id = u.id
      WHERE 
        cp.chat_id = $1 AND 
        cp.user_id != $2  -- <-- KUNCI UTAMA: user_id BUKAN 'userId' (penerima)
      LIMIT 1;
    `;
    
    const result = await db.query(query, [chatId, userId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Lawan bicara tidak ditemukan" });
    }

    // Kirim kembali info 'lawan bicara' (si pengirim)
    res.status(200).json({ user: result.rows[0] });

  } catch (err) {
    console.error("Error mengambil detail chat:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};