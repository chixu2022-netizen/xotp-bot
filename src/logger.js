const winston = require('winston');

// Mask phone numbers in logs for privacy (show only last 4 digits)
const maskPhone = (phone) => {
  if (!phone || phone.length < 4) return '****';
  return '***' + phone.slice(-4);
};

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      const metaStr = Object.keys(meta).length ? JSON.stringify(meta) : '';
      return `${timestamp} [${level.toUpperCase()}] ${message} ${metaStr}`;
    })
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/app.log', maxsize: 5242880, maxFiles: 3 })
  ]
});

module.exports = { logger, maskPhone };
