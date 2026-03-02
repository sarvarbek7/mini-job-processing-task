const { Client } = require('pg');

async function test() {
  const c = new Client({
    host: 'localhost',
    port: 5432,
    user: 'postgres',
    password: 'root',
    database: 'postgres',
  });

  try {
    await c.connect();
    console.log('Connected to postgres DB on port 5432');

    // Create job_platform if it doesn't exist
    try {
      await c.query('CREATE DATABASE job_platform');
      console.log('Created job_platform database!');
    } catch (e) {
      if (e.code === '42P04') {
        console.log('job_platform database already exists');
      } else {
        console.error('Create DB error:', e.message);
      }
    }

    await c.end();
  } catch (e) {
    console.error('Connection failed:', e.message);
  }
}

test();
