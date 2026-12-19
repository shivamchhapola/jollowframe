import type { ProductionDocument } from '$lib/types/production';
import type { ComputedScriptMetrics } from '$lib/types/production';

/**
 * Generate a GiveMotion HTML timeline from the production document
 * This creates an animated HTML preview locked to the timeline.json
 */
export function generateTimelineHtml(doc: ProductionDocument): string {
	const metrics = computeScriptMetrics(doc.narration.lines);

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<style>
		* {
			margin: 0;
			padding: 0;
			box-sizing: border-box;
		}

		body {
			font-family: 'Inter', system-ui, sans-serif;
			background: #0f0f0f;
			color: white;
			overflow: hidden;
			height: 100vh;
			width: 100vw;
		}

		#timeline-container {
			position: relative;
			width: 100%;
			height: 100%;
			background: linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%);
		}

		.scene {
			position: absolute;
			top: 0;
			left: 0;
			width: 100%;
			height: 100%;
			opacity: 0;
			transition: opacity 0.3s ease-in-out;
			background-size: cover;
			background-position: center;
		}

		.scene.active {
			opacity: 1;
		}

		.ui-overlay {
			position: absolute;
			bottom: 20px;
			left: 50%;
			transform: translateX(-50%);
			background: rgba(0, 0, 0, 0.7);
			padding: 12px 24px;
			border-radius: 8px;
			font-size: 14px;
			color: white;
		}

		.scene-text {
			position: absolute;
			bottom: 60px;
			left: 50%;
			transform: translateX(-50%);
			font-size: 24px;
			font-weight: 600;
			color: white;
			text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.8);
			text-align: center;
			max-width: 80%;
		}

		.stats {
			position: absolute;
			top: 20px;
			left: 20px;
			background: rgba(0, 0, 0, 0.7);
			padding: 12px 16px;
			border-radius: 8px;
			font-size: 12px;
			color: white;
			font-family: monospace;
		}

		.playback-time {
			position: absolute;
			bottom: 60px;
			right: 20px;
			background: rgba(0, 0, 0, 0.7);
			padding: 12px 16px;
			border-radius: 8px;
			font-family: monospace;
			font-size: 16px;
			color: #f59e0b;
		}
	</style>
	<script>
		const timeline = ${JSON.stringify({
			scenes: doc.avBlueprint.visual.scenes,
			clipCount: doc.narration.lines.length,
			totalDuration: metrics.estimatedDurationSec
		})};

		document.addEventListener('DOMContentLoaded', () => {
			console.log('GiveMotion Timeline loaded');
			console.log('Scenes:', timeline.scenes.length);
			console.log('Total duration:', timeline.totalDuration, 'seconds');

			// Scene transition system
			let currentSceneIndex = 0;
			const sceneElements = Array.from(document.querySelectorAll('.scene'));
			const totalTime = timeline.totalDuration * 1000; // Convert to ms

			if (sceneElements.length === 0) return;

			// Set initial scene
			sceneElements.forEach((el, index) => {
				if (index === 0) {
					el.classList.add('active');
				}
			});

			// Simple scene transition animation
			function nextScene() {
				sceneElements[currentSceneIndex]?.classList.remove('active');

				currentSceneIndex = (currentSceneIndex + 1) % sceneElements.length;

				sceneElements[currentSceneIndex]?.classList.add('active');
			}

			// Auto-advance scenes based on calculated timing from avBlueprint
			// Using scene timings from the blueprint
			let cumulativeTime = 0;

			sceneElements.forEach((scene, index) => {
				const sceneData = timeline.scenes[index];
				const duration = (sceneData as any).estimatedDuration || (totalTime / sceneElements.length);

				setTimeout(() => {
					console.log(\`Scene \${index + 1} (\${sceneData.frameZeroVisual}) starting at \${cumulativeTime.toFixed(1)}s\`);
					// Scene activation is handled by the loop
				}, cumulativeTime * 1000);

				// Highlight scene
				cumulativeTime += duration;
			});

			// Continuous scene progression
			setTimeout(() => {
				setInterval(() => {
					nextScene();
				}, 2000); // Default 2-second scene duration for preview
			}, 500);
		});
	</script>
</head>
<body>
	<div id="timeline-container">
		${doc.avBlueprint.visual.scenes
			.map((scene, index) => `
				<div class="scene ${index === 0 ? 'active' : ''}" id="scene-${index}"
					 style="background: linear-gradient(135deg, ${toGradient(scene.heroVisual)}, ${toGradient(scene.heroVisual + ' variant 2')}); display: flex; align-items: center; justify-content: center; flex-direction: column; padding: 40px;">
					<h2 class="scene-text">${scene.title}</h2>
					<p style="color: ${scene.motionEnergy === 'kinetic' ? '#f97316' : 'white'}; opacity: 0.8; text-align: center;">
						${scene.heroVisual}
					</p>
				</div>
			`)
			.join('')}
		<div class="stats">
			<strong>GiveMotion Preview</strong><br>
			Scenes: ${doc.avBlueprint.visual.scenes.length}<br>
			Format: ${doc.brief.format}<br>
			Target: ${metrics.estimatedDurationSec}s
		</div>
		<div class="playback-time" id="playback-time">00:00</div>
		<div class="ui-overlay">
			🔊 Auto-playing · Press F to toggle fullscreen
		</div>
	</div>

	<script>
		function toGradient(feature) {
			const gradients = {
				'bold color contrast': 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)',
				'dark moody lighting': 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
				'bright tech surface': 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)',
				'nature outdoors': 'linear-gradient(135deg, #10b981 0%, #047857 100%)',
				'pastel dreaming': 'linear-gradient(135deg, #f472b6 0%, #db2777 100%)',
				'urban city': 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)',
				'cinematic storytelling': 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
				'clean minimalist': 'linear-gradient(135deg, #64748b 0%, #475569 100%)'
			};
			return gradients[feature] || 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)';
		}

		// Playback time display
		let startTime = Date.now();
		const totalTime = ${metrics.estimatedDurationSec * 1000};

		function updatePlaybackTime() {
			const elapsed = Date.now() - startTime;
			const seconds = Math.min(elapsed / 1000, totalTime / 1000);
			const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
			const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
			document.getElementById('playback-time')!.textContent = \`\${mins}:\${secs}\`;
		}

		setInterval(updatePlaybackTime, 100);

		// Fullscreen toggle
		document.addEventListener('keydown', (e) => {
			if (e.key.toLowerCase() === 'f') {
				if (!document.fullscreenElement) {
					document.documentElement.requestFullscreen().catch(console.error);
				} else {
					document.exitFullscreen().catch(console.error);
				}
			}
		});
	</script>
</body>
</html>`;
}

/**
 * Compute simplified metrics from narration lines
 */
function computeScriptMetrics(lines: ProductionDocument['narration']['lines']): ComputedScriptMetrics {
	const totalWords = lines.reduce((sum, line) => sum + line.text.split(/\s+/).length, 0);
	const estimatedDurationSec = (totalWords / 180) * 60; // Average 180 wpm for narration

	const sceneCount = new Set(lines.map((line) => line.sceneId)).size;

	return {
		lineTimings: [],
		totalWords,
		estimatedDurationSec: Math.max(15, Math.min(300, estimatedDurationSec)),
		effectiveWpm: estimatedDurationSec > 0 ? totalWords / (estimatedDurationSec / 60) : 0,
		sceneCount,
		avgSceneSec: sceneCount > 0 ? estimatedDurationSec / sceneCount : 0,
		hookWordCount: lines[0]?.text.split(/\s+/).length || 0,
		ostCoveragePct: 100,
		sceneRanges: (() => {
			const ranges: Record<number, { startSec: number; endSec: number; lineCount: number }> = {};

			if (lines.length === 0) return ranges;

			let currentLine = 0;
			let currentSceneId = lines[0].sceneId;

			for (let sec = 0; sec < estimatedDurationSec; sec) {
				const nextSceneIndex = lines.findIndex((l, i) => i > currentLine && l.sceneId !== currentSceneId);
				const sceneLines = nextSceneIndex !== -1 ? nextSceneIndex - currentLine : lines.length - currentLine;
				const sceneDuration = (estimatedDurationSec / sceneCount) * sceneLines;

				ranges[currentSceneId] = {
					startSec: sec,
					endSec: Math.min(sec + sceneDuration, estimatedDurationSec),
					lineCount: sceneLines
				};

				currentLine += sceneLines;
				if (currentLine >= lines.length) {
					break;
				}
				currentSceneId = lines[currentLine].sceneId;
				sec = Math.min(sec + sceneDuration, estimatedDurationSec);
			}

			return ranges;
		})()
	};
}
