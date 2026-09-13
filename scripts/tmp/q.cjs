const url=require("fs").readFileSync(".env.vercel","utf8").match(/^DATABASE_URL=(.*)$/m)[1].trim();
const {neon}=require("@neondatabase/serverless");const sql=neon(url);
(async()=>{const pat='%example.com'; console.log(await sql`select email, first_name, email_verified_at, created_at from users where email not like ${pat} order by created_at desc limit 5`);})();
