import sql from 'mssql';
import { config } from '../config.js';

// TypeORM veritabanının kendisini oluşturmaz; bu yardımcılar master üzerinden çalışır.
async function withMaster(fn) {
  const pool = await sql.connect({
    server: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: 'master',
    options: { trustServerCertificate: config.db.trustServerCertificate },
  });
  try {
    return await fn(pool);
  } finally {
    await pool.close();
  }
}

export function ensureDatabase(name) {
  return withMaster(async (pool) => {
    const result = await pool.request().input('name', sql.NVarChar, name)
      .query('SELECT 1 AS found FROM sys.databases WHERE name = @name');
    if (result.recordset.length > 0) return false;
    await pool.request().batch(`CREATE DATABASE [${name.replaceAll(']', ']]')}]`);
    return true;
  });
}

export function dropDatabase(name) {
  const quoted = `[${name.replaceAll(']', ']]')}]`;
  return withMaster((pool) => pool.request().batch(`
    IF DB_ID(N'${name.replaceAll("'", "''")}') IS NOT NULL
    BEGIN
      ALTER DATABASE ${quoted} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
      DROP DATABASE ${quoted};
    END`));
}
