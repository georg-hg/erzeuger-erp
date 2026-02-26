const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'erzeuger-secret-key-bitte-aendern';

/**
 * Middleware: JWT-Token prüfen
 */
const authenticate = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer <token>

  if (!token) {
    return res.status(401).json({ error: 'Kein Token vorhanden. Bitte einloggen.' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Token ungültig oder abgelaufen.' });
    }
    req.user = user;
    next();
  });
};

/**
 * Middleware: Rolle prüfen
 */
const authorize = (...rollen) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Nicht authentifiziert.' });
    }
    if (!rollen.includes(req.user.rolle)) {
      return res.status(403).json({ error: 'Keine Berechtigung für diese Aktion.' });
    }
    next();
  };
};

/**
 * JWT-Token erstellen
 */
const createToken = (benutzer) => {
  return jwt.sign(
    { id: benutzer.id, benutzername: benutzer.benutzername, rolle: benutzer.rolle,
      mandant_id: benutzer.mandant_id || 1 },
    JWT_SECRET,
    { expiresIn: '8h' }
  );
};

module.exports = { authenticate, authorize, createToken };
