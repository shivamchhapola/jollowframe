<script lang="ts">
	import { page } from '$app/stores';
	import StudioQueueView from '$lib/components/studio/StudioQueueView.svelte';

	let channelId = $derived($page.params.channelId || '');
</script>

<StudioQueueView lockedChannelId={channelId} />
