// Migration files are imported as text: import sql from "./001_init.sql" with { type: "text" };
declare module "*.sql" {
	const sql: string;
	export default sql;
}
