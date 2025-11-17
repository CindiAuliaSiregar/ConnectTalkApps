// src/messageController.js (VERSI PERBAIKAN)
const db = require('./db');

// DELETE /api/messages/:messageId
exports.deleteMessage = async (req, res) => {
  const { messageId } = req.params;
  const { mode } = req.body; // 'me' atau 'everyone'
  const userId = req.user.userId;

  try {
    // Cek pesan
    const msgCheck = await db.query(
      `SELECT m.sender_id, m.chat_id, cp.role 
       FROM messages m 
       JOIN chat_participants cp ON m.chat_id = cp.chat_id AND cp.user_id = $1
       WHERE m.id = $2`,
      [userId, messageId]
    );

    if (msgCheck.rows.length === 0) return res.status(404).json({ message: "Pesan tidak ditemukan" });
    
    const { sender_id, role } = msgCheck.rows[0];
    const isMyMessage = sender_id === userId;
    const isAdmin = role === 'admin';

    if (mode === 'everyone') {
      // --- HAPUS UNTUK SEMUA ---
      // Syarat: Pesan sendiri ATAU Admin
      if (!isMyMessage && !isAdmin) {
        return res.status(403).json({ message: "Tidak izin hapus untuk semua" });
      }
      const result = await db.query(
        "UPDATE messages SET is_deleted = true, deleted_by = $1, content = '🚫 Pesan ini telah dihapus' WHERE id = $2 RETURNING *",
        [userId, messageId]
      );
      return res.status(200).json({ type: 'everyone', message: result.rows[0] });

    } else {
      // --- HAPUS UNTUK SAYA ---
      // Tambahkan ID user ke array 'deleted_for'
      const result = await db.query(
        "UPDATE messages SET deleted_for = array_append(deleted_for, $1) WHERE id = $2 RETURNING *",
        [userId, messageId]
      );
      return res.status(200).json({ type: 'me', messageId });
    }

  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error server" });
  }
};