import { hash, Algorithm } from "@node-rs/argon2";
import type postgres from "postgres";
import { fixtures } from "../test-support/index.ts";

export async function seedIdentity(tx: postgres.TransactionSql) {
	for (const role of fixtures) {
		const id = `demo-${role}`;
		const [user] = await tx`select password_hash from users where id=${id}`;
		if (user.password_hash) continue;
		const password = await hash(`fictional-${role.toLowerCase()}`, {
			algorithm: Algorithm.Argon2id,
			memoryCost: 19456,
			timeCost: 2,
			parallelism: 1,
		});
		await tx`update users set password_hash=${password},fixture=true,adult_verified=${role !== "WORKER"} where id=${id}`;
		await tx`insert into neighborhood_memberships values(${id},'Solterra Demo','active')`;
	}
	await tx`insert into user_roles values('demo-HOMEOWNER','GUARDIAN') on conflict do nothing`;
	await tx`insert into neighborhood_memberships values('demo-ADMIN','Maple Grove Demo','active') on conflict do nothing`;
	await tx`insert into guardian_policies(child) values('demo-WORKER') on conflict do nothing`;
}
