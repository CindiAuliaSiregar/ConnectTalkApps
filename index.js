// index.js (Backend Lengkap - Fitur Status Pesan Sempurna)

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const db = require('./src/db');

const authController = require('./src/authController');
const contactController = require('./src/contactController');
const chatController = require('./src/chatController');
const messageController = require('./src/messageController');
const userController = require('./src/userController');
const groupController = require('./src/groupController');
const authMiddleware = require('./src/authMiddleware');

const app = express();
const PORT = process.env.PORT || 3001;
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "http://localhost:5173", methods: ["GET", "POST"] }
});

// --- API Routes ---
app.get('/', (req, res) => res.send('Server Ready'));
app.post('/api/auth/register', authController.register);
app.post('/api/auth/login', authController.login);
app.get('/api/contacts', authMiddleware, contactController.getContacts);
app.post('/api/contacts', authMiddleware, contactController.addContact);
app.put('/api/contacts/:id', authMiddleware, contactController.updateContact);
app.delete('/api/contacts/:id', authMiddleware, contactController.deleteContact);
app.post('/api/chats/private', authMiddleware, chatController.findOrCreatePrivateChat);
app.get('/api/chats/:chatId/messages', authMiddleware, chatController.getChatMessages);
app.get('/api/chats/:chatId/details', authMiddleware, chatController.getChatDetails);
app.delete('/api/messages/:messageId', authMiddleware, messageController.deleteMessage);
app.put('/api/users/profile', authMiddleware, userController.updateProfile);
app.post('/api/groups', authMiddleware, groupController.createGroup);
app.get('/api/groups', authMiddleware, groupController.getMyGroups);
app.put('/api/groups/:chatId/info', authMiddleware, groupController.updateGroupInfo);
app.post('/api/groups/:chatId/participants', authMiddleware, groupController.addParticipants);
app.delete('/api/groups/:chatId/participants/:userId', authMiddleware, groupController.removeParticipant);
app.get('/api/groups/:chatId/members', authMiddleware, groupController.getGroupMembers);
app.put('/api/groups/:chatId/settings', authMiddleware, groupController.updateGroupSettings);
app.put('/api/groups/:chatId/participants/:userId/role', authMiddleware, groupController.toggleAdmin);
app.put('/api/users/account', authMiddleware, userController.updateAccount);
app.delete('/api/users/account', authMiddleware, userController.deleteAccount);


// --- Socket Middleware ---
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error('No token'));
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = decoded;
    next();
  } catch (err) {
    return next(new Error('Invalid token'));
  }
});

// --- Socket Logic ---
const onlineUsers = new Map(); // Map<userId, Set<socketId>>

io.on('connection', (socket) => {
  const { userId, username } = socket.user;
  console.log(`User Connected: ${username} (${userId})`);

  // 1. Handle Online Status
  if (!onlineUsers.has(userId)) {
    onlineUsers.set(userId, new Set());
    socket.broadcast.emit('userOnline', { userId });
  }
  onlineUsers.get(userId).add(socket.id);
  socket.emit('onlineUsersList', Array.from(onlineUsers.keys()));

  // 2. Auto-Join Rooms & Mark Pending Messages as Delivered
  (async () => {
    try {
      const allChats = await db.query("SELECT chat_id FROM chat_participants WHERE user_id = $1", [userId]);
      allChats.rows.forEach(chat => socket.join(chat.chat_id));
      
      // Update semua pesan yg belum 'delivered' untuk user ini menjadi 'delivered'
      // (Karena user baru saja online)
      // Note: Query ini agak kompleks, untuk simplifikasi kita handle via event client saja
    } catch (err) { console.error(err); }
  })();

  socket.on('joinRoom', (chatId) => socket.join(chatId));


  socket.on('typing', (data) => {
    socket.to(data.chatId).emit('userTyping', {
      senderId: userId, username, chatId: data.chatId
    });
  });

  // --- LOGIKA KIRIM PESAN (Status Awal: Sent) ---
 socket.on('sendMessage', async (data) => {
    const { chatId, content, type = 'text', replyToId } = data; // <-- Terima replyToId
    const senderId = socket.user.userId;
    const username = socket.user.username;

    try {
      const result = await db.query(
        "INSERT INTO messages (chat_id, sender_id, content, type, reply_to_id) VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at",
        [chatId, senderId, content, type, replyToId]
      );
      
      // Kita perlu fetch ulang sedikit info reply untuk dikirim ke socket (agar real-time UI bagus)
      let replyData = {};
      if (replyToId) {
         const rRes = await db.query("SELECT m.content, u.username FROM messages m JOIN users u ON m.sender_id = u.id WHERE m.id = $1", [replyToId]);
         if(rRes.rows.length > 0) {
            replyData = { reply_content: rRes.rows[0].content, reply_username: rRes.rows[0].username };
         }
      }

      const newMessage = {
        id: result.rows[0].id, chat_id: chatId, sender_id: senderId,
        content, type, is_read: false, is_delivered: false,
        created_at: result.rows[0].created_at, username,
        reply_to_id: replyToId, ...replyData // Gabungkan info reply
      };

      io.to(chatId).emit('newMessage', newMessage);
    } catch (err) { console.error(err); }
  });

  socket.on('messageDeletedEveryone', (data) => {
     socket.to(data.chatId).emit('messageDeleted', { 
       messageId: data.messageId, 
       chatId: data.chatId 
     });
  });

  // --- LOGIKA BARU: TANDA DITERIMA (Delivered - Centang 2 Abu) ---
  // Dipanggil otomatis oleh Frontend penerima saat menerima 'newMessage'
  socket.on('markAsDelivered', async (data) => {
    const { messageId, chatId } = data;
    // Jangan tandai pesan sendiri
    try {
      await db.query("UPDATE messages SET is_delivered = true WHERE id = $1 AND sender_id != $2", [messageId, userId]);
      // Beri tahu pengirim: "Pesan ini sudah sampai"
      io.to(chatId).emit('messageStatusUpdate', { messageId, status: 'delivered' });
    } catch (err) { console.error(err); }
  });

  // --- LOGIKA TANDA DIBACA (Read - Centang 2 Biru) ---
  // Dipanggil saat user membuka chat
  socket.on('markAsRead', async (data) => {
    const { chatId } = data;
    try {
      await db.query(
        "UPDATE messages SET is_read = true, is_delivered = true WHERE chat_id = $1 AND sender_id != $2",
        [chatId, userId]
      );
      // Beri tahu pengirim: "Semua pesan di chat ini sudah dibaca"
      io.to(chatId).emit('messagesRead', { chatId });
    } catch (err) { console.error(err); }
  });

socket.on("callUser", (data) => {
    const { userToCall, signalData, from, name, isVideoCall } = data; // <-- Tambah isVideoCall
    
    const receiverSockets = onlineUsers.get(userToCall);
    if (receiverSockets) {
      receiverSockets.forEach(sockId => {
        io.to(sockId).emit("callUser", { 
          signal: signalData, 
          from, 
          name,
          isVideoCall // <-- Teruskan info ini ke penerima
        });
      });
    }
  });

  socket.on("answerCall", (data) => {
    console.log(`[CALL DEBUG] Panggilan dijawab oleh socket penerima. Mengirim balik ke penelpon.`);
    const callerSockets = onlineUsers.get(data.to); // 'to' di sini adalah ID si penelpon asli
    if (callerSockets) {
       callerSockets.forEach(sockId => {
          io.to(sockId).emit("callAccepted", data.signal);
       });
    }
  });

    socket.on("endCall", (data) => {
     const targetSockets = onlineUsers.get(data.to);
     if(targetSockets) {
        targetSockets.forEach(sockId => io.to(sockId).emit("callEnded"));
     }
  });


  socket.on('disconnect', () => {
    if (onlineUsers.has(userId)) {
      onlineUsers.get(userId).delete(socket.id);
      if (onlineUsers.get(userId).size === 0) {
        onlineUsers.delete(userId);
        socket.broadcast.emit('userOffline', { userId });
      }
    }
  });

  // --- FITUR REAL-TIME GRUP ---

  // 1. Saat Grup Dibuat / Diupdate Foto / Diupdate Nama
  // Frontend pengubah harus mengirim event ini setelah sukses API
  socket.on('groupUpdated', (data) => {
    // Beri tahu semua orang di grup itu untuk refresh data grup mereka
    socket.to(data.chatId).emit('refreshGroupData', { chatId: data.chatId });
  });

  // 2. Saat Anggota Ditambahkan
  socket.on('memberAdded', (data) => {
    const { memberIds, chatId } = data; // memberIds adalah array ID user baru
    // Kita harus cari socket ID untuk user-user tersebut dan suruh mereka join room
    memberIds.forEach(mId => {
      // Cari socket ID dari map 'onlineUsers'
      const userSockets = onlineUsers.get(mId);
      if (userSockets) {
        userSockets.forEach(sockId => {
           io.to(sockId).emit('addedToGroup', { chatId }); // Beri tahu user dia masuk grup
           // Secara paksa join-kan socket dia ke room (Server Side Join)
           io.sockets.sockets.get(sockId)?.join(chatId);
        });
      }
    });
    // Beri tahu anggota lama untuk refresh list member
    socket.to(chatId).emit('refreshGroupData', { chatId });
  });

  // 3. Saat Anggota Dikeluarkan
  socket.on('memberRemoved', (data) => {
    const { userId, chatId } = data; // User yang ditendang
    
    // Beri tahu user yang ditendang
    const userSockets = onlineUsers.get(userId);
    if (userSockets) {
      userSockets.forEach(sockId => {
        io.to(sockId).emit('removedFromGroup', { chatId });
        // Paksa leave room
        io.sockets.sockets.get(sockId)?.leave(chatId);
      });
    }
    // Beri tahu sisa anggota
    socket.to(chatId).emit('refreshGroupData', { chatId });
  });

socket.on('groupSettingsUpdated', (data) => {
    socket.to(data.chatId).emit('refreshGroupData', { chatId: data.chatId });
  });

});

server.listen(PORT, () => console.log(`Server running on port ${PORT}`));