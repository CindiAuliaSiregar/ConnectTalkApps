// src/authMiddleware.js
const jwt = require('jsonwebtoken');

module.exports = (req, res, next) => {
  // Ambil token dari header 'Authorization'
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ message: 'Akses ditolak. Tidak ada token.' });
  }

  // Token biasanya dikirim sebagai "Bearer [token]"
  const token = authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ message: 'Format token salah.' });
  }

  try {
    // Verifikasi token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Simpan data user (dari token) ke objek 'req'
    req.user = decoded; // Ini akan berisi { userId: '...', username: '...' }
    next(); // Lanjutkan ke controller
  } catch (err) {
    res.status(401).json({ message: 'Token tidak valid.' });
  }
};