import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { browseForFolder, validateFreeLlmApiDir } from '$lib/server/freellmapi';

export const POST: RequestHandler = async () => {
	const result = await browseForFolder();
	if (result.cancelled || !result.path) {
		return json(result);
	}
	const validation = await validateFreeLlmApiDir(result.path);
	return json({
		cancelled: false,
		path: result.path,
		validation
	});
};
