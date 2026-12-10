// Express application setup. Feature routes (login, dashboard, check-in/out,
// waitlist, ...) are added by their own Jira stories.
const path = require('path');
const express = require('express');
const { db } = require('./db');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/', (req, res) => {
  res.render('index', { title: 'NTPU FitPulse' });
});

// Quick check that the server and database are up.
app.get('/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok' });
});

app.use((req, res) => {
  res.status(404).render('not-found', { title: '找不到頁面' });
});

module.exports = app;
