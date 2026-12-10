// Images imported by the UI resolve to a URL (Vite inlines small ones as data: URIs).
declare module "*.svg" {
	const url: string;
	export default url;
}
