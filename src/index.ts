import express from 'express';
// import { sql  } from '@prisma/client';
import { PrismaClient, Prisma } from '../generated/prisma/index.js';
import crypto from 'crypto';
import type { LinkPrecedence } from '../generated/prisma/index.js';
// import { emit } from 'process';

const prisma = new PrismaClient();
const app = express();
app.use(express.json());


// Helpers Function

function normalizeEmail(e?: string | null): string | null  {
    if(!e){
        return null;
    }
    return e.trim().toLowerCase();
}

function normalizePhone(p?: string | null): string | null {
    if(!p){
        return null;
    }
    const digits = p.replace(/[^\d+]/g, "");
    return digits.length ? digits : null;
}

function advisoryKey(email: string | null, phone: string | null): bigint {
    const h = crypto.createHash("sha256");
    h.update(email ?? "");
    h.update("|");
    h.update(phone ?? "");

    const buf = h.digest();

    const hi = buf.readUint32BE(0);
    const lo = buf.readUint32BE(4);

    const v = (BigInt(hi) << 32n) | BigInt(lo);
    return BigInt.asIntN(64, v);
}

async function pgAdvisoryLock(key : bigint){
    await prisma.$executeRawUnsafe(`SELECT pg_advisory_lock(${key.toString()})`);
}

async function pgAdvisoryUnlock(key : bigint){
    await prisma.$executeRawUnsafe(`SELECT pg_advisory_unlock(${key.toString()})`);
}


// Now Core Code

type ContactRow = {
    id : number;
    email : string | null;
    phone : string | null;
    linkPrecedence : LinkPrecedence;
    linkedId : number | null;
    createdAt : Date;
    deletedAt : Date | null;
};

async function fetchGroup (
    email : string | null,
    phone : string | null,
    client: Prisma.TransactionClient
): Promise<ContactRow[]> {

let frontier : ContactRow[] = await client.$queryRaw<ContactRow[]>`
Select * from "Contact" 
Where "deletedAt" IS NULL
AND (
    (${email ? Prisma.sql`"email" = ${email}` : Prisma.sql`FALSE`})
    OR
    (${phone ? Prisma.sql`"phone" = ${phone}` : Prisma.sql`FALSE`})
)`;
console.log(frontier);
const byId = new Map<number, ContactRow>();
const emails = new Set<String>();
const phones = new Set<String>();
const ids = new Set<number>();
const linkedIds = new Set<number>();


const add = (c: ContactRow) => {
    if(byId.has(c.id)) return false;
    byId.set(c.id, c);
    if(c.email) emails.add(c.email);
    if(c.phone) phones.add(c.phone);
    ids.add(c.id);
    if(c.linkedId) linkedIds.add(c.linkedId);
    return true;
};

frontier.forEach(add);


while(frontier.length){
    const eList = Array.from(emails);
    const pList = Array.from(phones);
    const idList = Array.from(ids);
    const lList = Array.from(linkedIds);

//    const conditions: Prisma.Sql[] = [];

// if (eList.length > 0) conditions.push(Prisma.sql`"email" IN (${Prisma.join(eList)})`);
// if (pList.length > 0) conditions.push(Prisma.sql`"phone" IN (${Prisma.join(pList)})`);
// if (idList.length > 0) conditions.push(Prisma.sql`"linkedId" IN (${Prisma.join(idList)})`);
// if (lList.length > 0) conditions.push(Prisma.sql`"id" IN (${Prisma.join(lList)})`);

// const whereCondition = conditions.length > 0
//     ? Prisma.sql.join(conditions, Prisma.sql` OR `)
//     : Prisma.sql`FALSE`;

// const more = await prisma.$queryRaw<ContactRow[]>`
//     SELECT * FROM "Contact"
//     WHERE "DeletedAt" IS NULL AND (${whereCondition})
// `;


const conditionStrings: string[] = [];

if (eList.length > 0) conditionStrings.push(`"email" IN (${eList.map(e => `'${e}'`).join(', ')})`);
if (pList.length > 0) conditionStrings.push(`"phone" IN (${pList.map(p => `'${p}'`).join(', ')})`);
if (idList.length > 0) conditionStrings.push(`"linkedId" IN (${idList.join(', ')})`);
if (lList.length > 0) conditionStrings.push(`"id" IN (${lList.join(', ')})`);

console.log(conditionStrings);
// Combine conditions or use FALSE
const whereCondition = conditionStrings.length > 0 ? conditionStrings.join(' OR ') : 'FALSE';

// Run query
const more = await prisma.$queryRaw<ContactRow[]>`
  SELECT * FROM "Contact"
  WHERE "deletedAt" IS NULL AND (${Prisma.raw(whereCondition)})
`;

//    const more = await prisma.$queryRaw<ContactRow[]>`
//     SELECT * FROM "Contact"
//     Where "DeletedAt" IS NULL AND (
//         ("email" IN (${Prisma.sql.join(eList)}))
//         OR ("phone" IN (${Prisma.join(pList)}))
//         OR ("linkedId" In (${Prisma.join(idList)}))
//         OR ("id" IN (${Prisma.join(lList)}))
//     )`;



frontier= [];
for(const c of more){
    if(add(c)) frontier.push(c);
}
}
return Array.from(byId.values());

}




function computePrimary(group: ContactRow[]): ContactRow {
  if (group.length === 0) {
    throw new Error("Group is empty");
  }
  return group
    .slice()
    .sort((a, b) =>
      a.createdAt.getTime() !== b.createdAt.getTime()
        ? a.createdAt.getTime() - b.createdAt.getTime()
        : a.id - b.id
    )[0]!;
}


function arraysForResponse( group: ContactRow[], primaryId: number){
    const uniqueEmails = new Set<String>();
    const uniquePhones = new Set<String>();

    let primaryEmail : string | null = null;
    let primaryPhone : string | null = null;

    const secondaryIds : number[]= [];

    for(const c of group){
        if(c.id === primaryId){
            primaryEmail = c.email ?? null;
            primaryPhone = c.phone ?? null;
        }
    }

    const emailList : string[]= [];
    if(primaryEmail){
        uniqueEmails.add(primaryEmail);
        emailList.push(primaryEmail);
    }
    const phoneList : string[] = [];
    if(primaryPhone){
        uniquePhones.add(primaryPhone);
        phoneList.push(primaryPhone);
    }


    for(const c of group){
        if(c.email && !uniqueEmails.has(c.email)){
            uniqueEmails.add(c.email);
            emailList.push(c.email);
        }

        if(c.phone && !uniquePhones.has(c.phone)){
            uniquePhones.add(c.phone);
            phoneList.push(c.phone);
        }
        if(c.id !== primaryId) secondaryIds.push(c.id);
    }
    return {emailList, phoneList, secondaryIds};
}



app.post("/identify", async(req, res) => {
    let {email, phone} = req.body as {
        email?: string | null;
        phone?: string | null;
    };

    email = normalizeEmail(email ?? null);
    phone = normalizePhone(phone ?? null);
//  console.log(email, phone);
    if(!email && !phone){
        return res.status(400).json({error: "email or phone is required"});
    }

    const key = advisoryKey(email, phone);
    // console.log(key);

    try {
        await pgAdvisoryLock(key);

        const result = await prisma.$transaction(async (tx: Prisma.TransactionClient)=>{
            let group = await fetchGroup(email, phone, tx);

            if(group.length === 0){
                const created = await tx.contact.create({
                    data:{
                        email,
                        phone,
                        linkPrecedence : "primary",
                    },
                });

                return {
                    primaryContactId : created.id,
                    emails: created.email? [created.email] : [],
                    phone: created.phone? [created.phone] : [],
                    secondaryContactId : [],
                };
            }

            const primary = computePrimary(group);

            const others = group.filter((c) => c.id !== primary.id);
            const needDemote = others.filter((c) =>  c.linkPrecedence === "primary");
            if(needDemote.length){
                await tx.contact.updateMany({
                    where:  {
                        id: {in: needDemote.map((c) => c.id)}
                    },
                    data:{ linkPrecedence: "secondary", linkedId: primary.id},
                });
            }

            await tx.contact.updateMany({
                where: { id: { in: others.map((c) => c.id) } },
                data: {linkedId: primary.id, linkPrecedence: "secondary"},
            });

            group = await fetchGroup(email, phone, tx);

            const hasEmail = !!email && group.some((c) => c.email === email);
            const hasPhone = !!phone && group.some((c) => c.phone === phone);

            const hasExactPair = !!email && !!phone && group.some((c) => c.email === email && c.phone === phone);   
            
            
            const shouldCreateSecondary = ((email && hasPhone) || (phone && hasEmail)) &&
                                          ((email && !hasEmail) || (phone && !hasPhone)) &&
                                          !hasExactPair;

                                          if(shouldCreateSecondary){
                                          await tx.contact.create({
                                                data:{
                                                    email,
                                                    phone,
                                                    linkPrecedence: "secondary",
                                                    linkedId : primary.id,
                                                },
                                            });
                                            group = await fetchGroup(email, phone,tx);
                                          }
                                          const {emailList, phoneList, secondaryIds} = arraysForResponse(group, primary.id);

                                          return{
                                            primaryContactId: primary.id,
                                            email : emailList,
                                            phone: phone,
                                            secondaryContactIds: secondaryIds,
                                          };
        },
     {
    timeout: 20000 // 20 seconds
  }
);
        return res.status(200).json({contact: result});
    } catch (error) {
     console.error(error);
    return res.status(500).json({ error: "internal_error" });
  } finally {
    await pgAdvisoryUnlock(key);
  }
})

app.get("/healthz", (_req, res) => res.send("ok"));

app.listen(process.env.PORT || 3000, () => {
  console.log("Identity service listening on port 3000");
});