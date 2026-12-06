const express = require('express');
const router = express.Router();

router.get('/market-trends', (req, res) => {
  return res.status(410).json({ success: false, message: 'Market trends cron has been removed.' });
});

module.exports = router;
