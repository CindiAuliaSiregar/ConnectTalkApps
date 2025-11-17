// src/contactController.js (VERSI PERBAIKAN)
const db = require('./db');

// GET /api/contacts
exports.getContacts = async (req, res) => {
  const ownerUserId = req.user.userId;
  try {
    // Query yang lebih kuat dengan alias untuk menghindari kebingungan 'id'
    const query = `
      SELECT 
         c.id as contact_table_id, 
         c.display_name, 
         u.id as user_id, 
         u.custom_id, 
         u.username,
         u.profile_pic_url 
       FROM contacts c
       JOIN users u ON c.contact_user_id = u.id
       WHERE c.owner_user_id = $1
    `;
    const result = await db.query(query, [ownerUserId]);
    res.status(200).json(result.rows);
  } catch (err) {
    console.error("Error mengambil kontak:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};

// POST /api/contacts
exports.addContact = async (req, res) => {
  const ownerUserId = req.user.userId;
  const { custom_id, display_name } = req.body;

  if (!custom_id || !display_name) {
    return res.status(400).json({ message: 'ID Kustom dan Nama Tampilan wajib diisi' });
  }
  
  try {
    const userToAdd = await db.query("SELECT id FROM users WHERE custom_id = $1", [custom_id]);

    if (userToAdd.rows.length === 0) {
      return res.status(404).json({ message: 'Pengguna dengan ID tersebut tidak ditemukan' });
    }
    
    const contactUserId = userToAdd.rows[0].id;
    
    // INI ADALAH CEK PENTING: Mencegah Anda menambah diri sendiri
    if (contactUserId === ownerUserId) {
      return res.status(400).json({ message: 'Anda tidak bisa menambahkan diri sendiri' });
    }

    const newContact = await db.query(
      "INSERT INTO contacts (owner_user_id, contact_user_id, display_name) VALUES ($1, $2, $3) RETURNING *",
      [ownerUserId, contactUserId, display_name]
    );
    res.status(201).json({ message: 'Kontak berhasil ditambahkan', contact: newContact.rows[0] });

  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ message: 'Anda sudah menambahkan kontak ini' });
    }
    console.error("Error menambah kontak:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};

// Edit Kontak
exports.updateContact = async (req, res) => {
  const { id } = req.params; // Ini adalah 'id' dari tabel 'contacts'
  const { display_name } = req.body;
  const ownerUserId = req.user.userId;

  if (!display_name) {
    return res.status(400).json({ message: 'Nama tampilan wajib diisi' });
  }

  try {
    const result = await db.query(
      "UPDATE contacts SET display_name = $1 WHERE id = $2 AND owner_user_id = $3 RETURNING *",
      [display_name, id, ownerUserId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Kontak tidak ditemukan atau Anda tidak punya izin" });
    }
    
    res.status(200).json({ message: "Nama kontak berhasil diperbarui", contact: result.rows[0] });

  } catch (err) {
    console.error("Error mengedit kontak:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};

// Hapus Kontak
exports.deleteContact = async (req, res) => {
  const { id } = req.params; // Ini adalah 'id' dari tabel 'contacts'
  const ownerUserId = req.user.userId;

  try {
    const result = await db.query(
      "DELETE FROM contacts WHERE id = $1 AND owner_user_id = $2 RETURNING *",
      [id, ownerUserId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Kontak tidak ditemukan atau Anda tidak punya izin" });
    }
    
    res.status(200).json({ message: "Kontak berhasil dihapus", deletedContact: result.rows[0] });

  } catch (err) {
    console.error("Error menghapus kontak:", err);
    res.status(500).json({ message: "Error server", error: err.message });
  }
};