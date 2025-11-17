// src/userController.js
const db = require('./db');

// PUT /api/users/profile
exports.updateProfile = async (req, res) => {
  const userId = req.user.userId;
  const { bio, profile_pic_url } = req.body;

  try {
    // Bangun query secara dinamis
    let query = 'UPDATE users SET ';
    const values = [];
    let paramIndex = 1;

    if (bio !== undefined) {
      query += `bio = $${paramIndex++} `;
      values.push(bio);
    }

    if (profile_pic_url !== undefined) {
      query += (values.length > 0 ? ', ' : '') + `profile_pic_url = $${paramIndex++} `;
      values.push(profile_pic_url);
    }
    
    // Jika tidak ada yang dikirim, jangan lakukan apa-apa
    if (values.length === 0) {
      return res.status(400).json({ message: 'Tidak ada data untuk diperbarui' });
    }

    query += `WHERE id = $${paramIndex++} RETURNING id, username, custom_id, bio, profile_pic_url`;
    values.push(userId);

    const result = await db.query(query, values);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Pengguna tidak ditemukan' });
    }

    res.status(200).json({ 
      message: 'Profil berhasil diperbarui', 
      user: result.rows[0] 
    });

  } catch (err) {
    console.error("Error memperbarui profil:", err);
    res.status(500).json({ message: 'Error server', error: err.message });
  }
};

// PUT /api/users/account (Update Username & Bio)
exports.updateAccount = async (req, res) => {
  const userId = req.user.userId;
  const { username, bio } = req.body;

  try {
    // Cek username unik jika diubah
    if (username) {
      const check = await db.query("SELECT id FROM users WHERE username = $1 AND id != $2", [username, userId]);
      if (check.rows.length > 0) return res.status(400).json({ message: "Username sudah dipakai" });
    }

    let query = "UPDATE users SET ";
    const values = [];
    let idx = 1;
    if (username) { query += `username=$${idx++} `; values.push(username); }
    if (bio) { query += (values.length>0?", ":"") + `bio=$${idx++} `; values.push(bio); }
    
    query += `WHERE id=$${idx} RETURNING *`; values.push(userId);

    const result = await db.query(query, values);
    res.status(200).json({ message: "Akun diperbarui", user: result.rows[0] });
  } catch(e) { res.status(500).json({message: "Error"}); }
};

// DELETE /api/users/account (Hapus Akun Permanen)
exports.deleteAccount = async (req, res) => {
  const userId = req.user.userId;
  try {
    await db.query("DELETE FROM users WHERE id = $1", [userId]);
    res.status(200).json({ message: "Akun dihapus permanen" });
  } catch(e) { res.status(500).json({message: "Error"}); }
};