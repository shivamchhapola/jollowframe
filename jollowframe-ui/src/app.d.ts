/// <reference types="svelte" />
/// <reference types="sveltekit" />

declare namespace App {
	interface Locals {}
	interface ThisPage {}
	interface Error {
		code: number;
		message: string;
	}
	interface Session {}
}