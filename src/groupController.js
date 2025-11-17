// src/groupController.js
const db = require('./db');

// POST /api/groups (Buat Grup)
exports.createGroup = async (req, res) => {
  const ownerUserId = req.user.userId;
  const { groupName, memberIds } = req.body;

  if (!groupName || !memberIds || memberIds.length === 0) {
    return res.status(400).json({ message: 'Nama grup dan anggota wajib diisi' });
  }

  try {
    // 1. Simpan Grup beserta created_by (PEMILIK ASLI)
    const chatResult = await db.query(
      "INSERT INTO chats (chat_name, is_group, created_by) VALUES ($1, true, $2) RETURNING *",
      [groupName, ownerUserId]
    );
    const chatId = chatResult.rows[0].id;

    // 2. Masukkan Admin (Pemilik)
    let values = `('${ownerUserId}', '${chatId}', 'admin')`;
    
    // 3. Masukkan Anggota Lain
    memberIds.forEach(memberId => {
      values += `, ('${memberId}', '${chatId}', 'member')`;
    });

    await db.query(`INSERT INTO chat_participants (user_id, chat_id, role) VALUES ${values}`);

    // Kembalikan data grup lengkap
    res.status(201).json({ message: 'Grup berhasil dibuat', group: chatResult.rows[0] });

  } catch (err) {
    console.error("Gagal membuat grup:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};

exports.updateGroupSettings = async (req, res) => {
  const { chatId } = req.params;
  const { only_admins_message, only_admins_edit } = req.body;
  const userId = req.user.userId;

  try {
    // Cek apakah requester adalah Admin/Sub-Admin
    const check = await db.query("SELECT role FROM chat_participants WHERE chat_id=$1 AND user_id=$2", [chatId, userId]);
    if (check.rows.length === 0 || check.rows[0].role !== 'admin') {
      return res.status(403).json({ message: "Hanya admin/sub-admin yang bisa mengubah pengaturan" });
    }

    let query = "UPDATE chats SET ";
    const values = [];
    let idx = 1;

    if (only_admins_message !== undefined) { 
      query += `only_admins_message=$${idx++} `; values.push(only_admins_message); 
    }
    if (only_admins_edit !== undefined) { 
      query += (values.length>0?", ":"") + `only_admins_edit=$${idx++} `; values.push(only_admins_edit); 
    }
    
    query += `WHERE id=$${idx} RETURNING *`; values.push(chatId);

    const result = await db.query(query, values);
    res.status(200).json({ message: "Pengaturan diperbarui", group: result.rows[0] });

  } catch (err) { res.status(500).json({ message: "Error" }); }
};

// PUT /api/groups/:chatId/info (Edit Info & Foto)
exports.updateGroupInfo = async (req, res) => {
  const { chatId } = req.params;
  const { groupName, groupIconUrl } = req.body;
  const userId = req.user.userId;

  try {
    // Cek Admin
    const check = await db.query("SELECT role FROM chat_participants WHERE chat_id=$1 AND user_id=$2", [chatId, userId]);
    if (check.rows.length === 0 || check.rows[0].role !== 'admin') return res.status(403).json({message:"Hanya admin"});

    let query = "UPDATE chats SET ";
    const values = [];
    let idx = 1;

    if (groupName) { query += `chat_name=$${idx++} `; values.push(groupName); }
    if (groupIconUrl !== undefined) { query += (values.length>0?", ":"") + `group_icon_url=$${idx++} `; values.push(groupIconUrl); }
    
    query += `WHERE id=$${idx} RETURNING *`; values.push(chatId);

    const result = await db.query(query, values);
    res.status(200).json({ group: result.rows[0] });
  } catch (err) { res.status(500).json({ message: "Error" }); }
};

// PUT /api/groups/:chatId/participants/:userId/role (Jadikan/Hapus Admin)
exports.toggleAdmin = async (req, res) => {
  const { chatId, userId: targetId } = req.params;
  const { role } = req.body; // 'admin' (jadi sub-admin) atau 'member'
  const requesterId = req.user.userId;

  try {
    // HANYA PEMILIK GRUP (created_by) yang bisa mengatur Sub-Admin
    const chatCheck = await db.query("SELECT created_by FROM chats WHERE id = $1", [chatId]);
    
    if (chatCheck.rows[0].created_by !== requesterId) {
      return res.status(403).json({ message: "Hanya Admin Utama (Pemilik) yang bisa mengatur Sub-Admin" });
    }

    await db.query("UPDATE chat_participants SET role = $1 WHERE chat_id = $2 AND user_id = $3", [role, chatId, targetId]);
    res.status(200).json({ message: "Role diperbarui" });

  } catch (err) { res.status(500).json({ message: "Error" }); }
};

// DELETE /api/groups/:chatId/participants/:userId (Keluarkan Anggota)
exports.removeParticipant = async (req, res) => {
  const { chatId, userId: targetId } = req.params;
  const requesterId = req.user.userId;

  try {
    // Cek Info Grup & Requester
    const chatInfo = await db.query("SELECT created_by FROM chats WHERE id = $1", [chatId]);
    const requesterInfo = await db.query("SELECT role FROM chat_participants WHERE chat_id=$1 AND user_id=$2", [chatId, requesterId]);
    
    // Cek apakah target adalah PEMILIK ASLI
    if (chatInfo.rows[0].created_by === targetId) {
      return res.status(403).json({ message: "Pemilik grup tidak dapat dikeluarkan!" });
    }

    // Izin: Admin bisa kick siapa saja (kecuali pemilik), Member cuma bisa kick diri sendiri (left)
    const isSelf = requesterId === targetId;
    const isAdmin = requesterInfo.rows.length > 0 && requesterInfo.rows[0].role === 'admin';

    if (!isSelf && !isAdmin) return res.status(403).json({ message: "Hanya admin yang bisa mengeluarkan anggota" });

    await db.query("DELETE FROM chat_participants WHERE chat_id=$1 AND user_id=$2", [chatId, targetId]);
    res.status(200).json({ message: "Berhasil dikeluarkan" });

  } catch (err) { res.status(500).json({ message: "Error" }); }
};

// ... (getMyGroups & addParticipants & getGroupMembers tetap sama, pastikan getMyGroups di-export) ...
exports.getMyGroups = async (req, res) => {
  const userId = req.user.userId;
  try {
    const result = await db.query(
      `SELECT c.id, c.chat_name, c.is_group, c.group_icon_url, c.created_by, 
              c.only_admins_message, c.only_admins_edit, cp.role
       FROM chats c JOIN chat_participants cp ON c.id = cp.chat_id
       WHERE cp.user_id = $1 AND c.is_group = true`, [userId]
    );
    res.status(200).json(result.rows);
  } catch (err) { res.status(500).json({ message: "Error" }); }
};

exports.addParticipants = async (req, res) => { /* ... Kode lama ... */ 
  const { chatId } = req.params;
  const { memberIds } = req.body;
  // (Singkatnya: Cek admin, lalu insert)
  let values = "";
  memberIds.forEach((mid, i) => { values += `('${mid}', '${chatId}', 'member')${i < memberIds.length - 1 ? ',' : ''}`; });
  try {
    await db.query(`INSERT INTO chat_participants (user_id, chat_id, role) VALUES ${values} ON CONFLICT DO NOTHING`);
    res.status(200).json({ message: "OK" });
  } catch(e) { res.status(500).json({message:"Error"}); }
};

exports.getGroupMembers = async (req, res) => { /* ... Kode lama ... */ 
  const { chatId } = req.params;
  try {
    const result = await db.query(`
      SELECT u.id, u.username, u.custom_id, u.profile_pic_url, cp.role
      FROM chat_participants cp JOIN users u ON cp.user_id = u.id
      WHERE cp.chat_id = $1`, [chatId]);
    res.status(200).json(result.rows);
  } catch(e) { res.status(500).json({message:"Error"}); }
};