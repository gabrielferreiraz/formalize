import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { hash } from "bcryptjs";
import { BCRYPT_COST } from "../lib/password";

const pool = new Pool({ connectionString: process.env.DATABASE_URL! });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Seed bloqueado em produção.");
  }

  // ── SUPER_ADMIN ────────────────────────────────────────────────────────────
  const superEmail = process.env.SEED_ADMIN_EMAIL || "admin@formalize.local";
  const superPass = process.env.SEED_ADMIN_PASSWORD || "DevAdmin!2026";
  const superHashed = await hash(superPass, BCRYPT_COST);

  const existingSuper = await prisma.user.findFirst({
    where: { email: superEmail, role: "SUPER_ADMIN" },
  });

  if (existingSuper) {
    await prisma.user.update({
      where: { id: existingSuper.id },
      data: { name: "Super Admin" },
    });
    console.log(`✔ SUPER_ADMIN atualizado: ${superEmail}`);
  } else {
    await prisma.user.create({
      data: { email: superEmail, password: superHashed, name: "Super Admin", role: "SUPER_ADMIN" },
    });
    console.log(`✔ SUPER_ADMIN criado: ${superEmail}`);
  }

  // ── Artista de teste (dados fictícios) ─────────────────────────────────────
  const demoCnpj = "00.000.000/0001-00";
  const demoData = {
    name: "Artista Demo",
    primaryColor: "#E8A045",
    secondaryColor: "#ffffff",
    whatsapp: "5511999999999",
    instagram: "https://www.instagram.com/artistademo/",
    instruments: "Bateria, Percussão, Guitarra, Baixo, Teclado",
    website: "www.artistademo.local",
    legalName: "Artista Demo Produções Artísticas LTDA",
    cnpj: demoCnpj,
    address: {
      rua: "Rua Exemplo",
      numero: "100",
      bairro: "Centro",
      cidade: "Campo Grande",
      estado: "MS",
    },
    bankInfo: {
      titular: "Artista Demo Produções Artísticas LTDA",
      pix: "00.000.000/0001-00",
      banco: "Banco Exemplo",
      conta: "000000-0",
      agencia: "0001",
    },
    status: "ACTIVE" as const,
  };

  const existingArtistRecord = await prisma.artist.findFirst({ where: { cnpj: demoCnpj } });
  const artist = existingArtistRecord
    ? await prisma.artist.update({ where: { id: existingArtistRecord.id }, data: demoData })
    : await prisma.artist.create({ data: demoData });
  console.log(`✔ Artista: ${artist.name} (id: ${artist.id})`);

  // ── ARTIST_ADMIN vinculado ao artista ──────────────────────────────────────
  const artistEmail = process.env.SEED_ARTIST_EMAIL || "artista@formalize.local";
  const artistPass = process.env.SEED_ARTIST_PASSWORD || "DevArtist!2026";
  const artistHashed = await hash(artistPass, BCRYPT_COST);

  const existingArtist = await prisma.user.findFirst({
    where: { email: artistEmail, artistId: artist.id },
  });

  if (existingArtist) {
    await prisma.user.update({
      where: { id: existingArtist.id },
      data: { name: "Artista Demo" },
    });
    console.log(`✔ ARTIST_ADMIN atualizado: ${artistEmail}`);
  } else {
    await prisma.user.create({
      data: {
        email: artistEmail,
        password: artistHashed,
        name: "Artista Demo",
        role: "ARTIST_ADMIN",
        artistId: artist.id,
      },
    });
    console.log(`✔ ARTIST_ADMIN criado: ${artistEmail}`);
  }

  console.log("");
  console.log(`  SUPER_ADMIN  →  ${superEmail}`);
  console.log(`  ARTIST_ADMIN →  ${artistEmail}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
