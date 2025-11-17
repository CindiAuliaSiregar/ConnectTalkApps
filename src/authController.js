// src/authController.js
const db = require('./db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

exports.register = async (req, res) => {
  const { custom_id, username, password } = req.body;

  // Validasi input (sederhana)
  if (!custom_id || !username || !password) {
    return res.status(400).json({ message: "Semua field wajib diisi" });
  }
  if (custom_id.length < 4 || custom_id.length > 14) {
    return res.status(400).json({ message: "ID harus 4-14 karakter" });
  }

  try {
    // Hash password
    const salt = await bcrypt.genSalt(10);
    const password_hash = await bcrypt.hash(password, salt);

    // Simpan ke database
    const newUser = await db.query(
      "INSERT INTO users (custom_id, username, password_hash) VALUES ($1, $2, $3) RETURNING id, username, custom_id",
      [custom_id, username, password_hash]
    );

    res.status(201).json({
      message: "Registrasi berhasil",
      user: newUser.rows[0]
    });

  } catch (err) {
    if (err.code === '23505') { // Error kode untuk unique violation
      return res.status(400).json({ message: "ID atau Username sudah digunakan" });
    }
    res.status(500).json({ message: "Error server", error: err.message });
  }
};

exports.login = async (req, res) => {
  const { custom_id, password } = req.body;

  try {
    // 1. Cari pengguna berdasarkan custom_id
    const userResult = await db.query("SELECT * FROM users WHERE custom_id = $1", [custom_id]);
    if (userResult.rows.length === 0) {
      return res.status(400).json({ message: "ID atau kata sandi salah" });
    }
    const user = userResult.rows[0];

    // 2. Cek kata sandi
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ message: "ID atau kata sandi salah" });
    }

    // 3. Buat Token (JWT)
    const token = jwt.sign(
      { userId: user.id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '7d' } // Token berlaku 7 hari
    );

    res.status(200).json({
      message: "Login berhasil",
      token,
      user: {
        id: user.id,
        username: user.username,
        custom_id: user.custom_id
      }
    });

  } catch (err) {
    res.status(500).json({ message: "Error server", error: err.message });
  }
};