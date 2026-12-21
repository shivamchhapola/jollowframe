import type { FactCheckNote, TimelineManifest } from '../../types/production';

export type VisualType =
	| 'photo'
	| 'footage'
	| 'map'
	| 'diagram'
	| 'illustration'
	| 'typography'
	| 'animation';

export type VisualRenderer = 'ffmpeg' | 'givemotion' | 'manim';

export type ShotTemplateId =
	| 'photo_ken_burns_editorial'
	| 'fullscreen_footage_captions'
	| 'map_location_markers'
	| 'scientific_cross_section'
	| 'timeline_sequence'
	| 'animated_stats_data'
	| 'editorial_title_hook'
	| 'split_screen_comparison'
	| 'archival_photo_labels';

export type AssetMediaType = 'image' | 'video';

export type AssetProviderId = 'wikimedia' | 'nasa' | 'internet-archive' | 'openverse' | 'pexels';

export type CameraMovementSpec = {
	type: 'static' | 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'pan_up' | 'pan_down' | 'ken_burns';
	intensity: number; // 0..1
};

export type TextOverlaySpec = {
	eyebrow?: string;
	headline?: string;
	subline?: string;
	label?: string;
	sourceCredit?: string;
	isIllustrativeBadge?: boolean;
	position?: 'top' | 'center' | 'bottom' | 'lower_third';
};

export type AssetSourceRequirements = {
	mediaTypes: AssetMediaType[];
	minWidth: number;
	minHeight: number;
	preferredProviders: AssetProviderId[];
	requireVerifiedLicense: boolean;
	subjectKeywords: string[];
	geographicTerms: string[];
	rejectGenericStock: boolean;
};

export type LicenseEvaluation = {
	allowed: boolean;
	normalizedLicense: string;
	requiresAttribution: boolean;
	reason: string;
};

export type DirectorShotKind = 'photo' | 'diagram' | 'illustration';

export type DirectorMotif =
	| 'map-route'
	| 'crater-cross-section'
	| 'erosion-layers'
	| 'impact-speed'
	| 'stat-cards'
	| 'split-comparison'
	| 'timeline'
	| 'title-card';

export type DirectorMetric = {
	value: string;
	label: string;
};

export type DirectorPlace = {
	name: string;
	lat: number | null;
	lon: number | null;
};

export type DirectorShotPlan = {
	sceneId: number;
	kind: DirectorShotKind;
	motif: DirectorMotif;
	headline: string;
	eyebrow: string;
	subline?: string;
	focalWord?: string;
	chips: string[];
	metrics: DirectorMetric[];
	annotations: string[];
	places: DirectorPlace[];
	subject: string;
	artNote: string;
	searchQueries: string[];
	mustShow: string;
	mustAvoid: string[];
	illustrationBrief: string;
};

export type DirectorPlan = {
	version: 1;
	projectId: string;
	channelId: string;
	generatedAt: string;
	basedOnTimelineHash: string;
	overallDirection: string;
	shots: DirectorShotPlan[];
	tokenUsage: TokenUsageLog[];
	model: string;
	usedFallback: boolean;
};

export type ImageVerificationVerdict = {
	accepted: boolean;
	score: number;
	description: string;
	issues: string[];
	reason: string;
	/** Exact named-subject match vs a clearly relevant topical/representative match. */
	matchLevel?: 'exact' | 'topical';
	modelUsed?: string;
	cached?: boolean;
	error?: string;
};

export type AssetCandidate = {
	id: string;
	provider: AssetProviderId;
	title: string;
	sourceWebsite: string;
	originalUrl: string;
	downloadUrl: string;
	creator: string | null;
	license: string;
	licenseUrl?: string | null;
	attributionRequired: boolean;
	attributionText: string;
	mediaType: AssetMediaType;
	width: number | null;
	height: number | null;
	durationSec: number | null;
	searchQuery: string;
	description?: string;
	relevanceScore: number;
	scoreBreakdown?: {
		subjectScore: number;
		geoScore: number;
		topicScore?: number;
		qualityScore: number;
		licenseScore: number;
		mediaMatchScore: number;
		penalties: number;
	};
	licenseEvaluation: LicenseEvaluation;
	localCachedPath: string | null;
	verification?: ImageVerificationVerdict;
};

export type FallbackStrategy = {
	type: 'givemotion_template' | 'manim_template' | 'ffmpeg_editorial_card';
	templateId: ShotTemplateId;
	reason: string;
	markIllustrative: boolean;
};

export type ShotComposition = {
	layout: 'full_bleed' | 'framed_editorial' | 'split_vertical' | 'split_horizontal' | 'centered_diagram';
	backgroundHex: string;
	surfaceHex: string;
	inkHex: string;
	accentHex: string;
	secondaryHex: string;
	illustrativeDisclaimer?: string;
};

export type TemplateParams = Record<string, unknown>;

export type VisualShot = {
	shotId: string;
	sceneId: number;
	startTime: number;
	endTime: number;
	narrationLineIds: string[];
	narrationText: string;
	visualType: VisualType;
	templateId: ShotTemplateId;
	visualDescription: string;
	assetSearchQueries: string[];
	assetSourceRequirements: AssetSourceRequirements;
	selectedAssets: AssetCandidate[];
	composition: ShotComposition;
	cameraMovement: CameraMovementSpec;
	animationInstructions: {
		enterEffect: 'fade' | 'cut' | 'slide_up' | 'zoom_in';
		exitEffect: 'fade' | 'cut';
		energy: 'calm' | 'brisk' | 'kinetic' | 'deadpan';
		templateParams?: TemplateParams;
	};
	textOverlay: TextOverlaySpec;
	renderer: VisualRenderer;
	fallbackStrategy: FallbackStrategy;
	usesIllustrativeFallback: boolean;
	isRealMedia: boolean;
	factCheckRefs: string[];
	director?: DirectorShotPlan;
};

export type TokenUsageLog = {
	stage: string;
	promptTokens: number;
	completionTokens: number;
	totalTokens: number;
	model: string;
	cached: boolean;
	at: string;
};

export type VisualBlueprint = {
	version: 1;
	projectId: string;
	channelId: string;
	generatedAt: string;
	totalDurationSec: number;
	resolution: [number, number];
	fps: number;
	realMediaTargetPct: number;
	realMediaActualPct: number;
	shots: VisualShot[];
	tokenUsage: TokenUsageLog[];
	basedOnTimelineHash: string;
};

export type FlaggedClaim = {
	claim: string;
	status: FactCheckNote['status'] | 'unsupported' | 'unverified';
	note: string;
	missingEvidence: string;
	relatedLineIds: string[];
	sourceUrl?: string;
};

export type FactualGateReport = {
	passed: boolean;
	projectId: string;
	channelId: string;
	checkedAt: string;
	totalClaims: number;
	verifiedCount: number;
	flaggedCount: number;
	flaggedClaims: FlaggedClaim[];
	summary: string;
};

export type ShotRenderStatus = 'pending' | 'rendered' | 'failed' | 'skipped_cached';

export type ShotRenderRecord = {
	shotId: string;
	status: ShotRenderStatus;
	rendererUsed: VisualRenderer;
	templateId: ShotTemplateId;
	outputPath: string | null;
	durationSec: number | null;
	width: number | null;
	height: number | null;
	fps: number | null;
	attempts: number;
	lastError: string | null;
	updatedAt: string;
	inputHash: string;
};

export type PipelineStageName =
	| 'load_project'
	| 'fact_gate'
	| 'visual_blueprint'
	| 'asset_research'
	| 'asset_download'
	| 'render_shots'
	| 'validate_shots'
	| 'compose_final'
	| 'validate_final'
	| 'write_manifest';

export type PipelineState = {
	version: 1;
	projectId: string;
	channelId: string;
	startedAt: string;
	updatedAt: string;
	completedStages: PipelineStageName[];
	lastError: string | null;
	shots: Record<string, ShotRenderRecord>;
	finalOutputPath: string | null;
	finalOutputValid: boolean;
	tokenBudget: number;
	tokensUsed: number;
	/** Per-call usage for non-blueprint stages (e.g. vision verification). */
	tokenUsage?: TokenUsageLog[];
};

export type AssetAttributionEntry = {
	shotId: string;
	provider: AssetProviderId;
	title: string;
	sourceWebsite: string;
	originalUrl: string;
	downloadUrl: string;
	creator: string | null;
	license: string;
	attributionRequired: boolean;
	attributionText: string;
	mediaType: AssetMediaType;
	width: number | null;
	height: number | null;
	durationSec: number | null;
	searchQuery: string;
	relevanceScore: number;
	localCachedPath: string | null;
};

export type AssetAttributionManifest = {
	version: 1;
	projectId: string;
	channelId: string;
	generatedAt: string;
	totalShots: number;
	realMediaShots: number;
	illustrativeShots: number;
	realMediaScreenTimeSec: number;
	totalDurationSec: number;
	realMediaScreenTimePct: number;
	assets: AssetAttributionEntry[];
	illustrativeShotIds: string[];
};

export type LicensePolicy = {
	allowNonCommercial: boolean;
	allowNoDerivatives: boolean;
	allowUnknownLicense: boolean;
	requireAttributionInfo: boolean;
};

export type VisualPipelineConfig = {
	width: number;
	height: number;
	fps: number;
	realMediaTargetPct: number;
	maxShotRetries: number;
	tokenBudget: number;
	useLlmPlanning: boolean;
	allowUnverifiedClaims: boolean;
	licensePolicy: LicensePolicy;
	pexelsApiKey?: string;
	cacheDir?: string;
};

export type VideoProbeInfo = {
	valid: boolean;
	width: number | null;
	height: number | null;
	fps: number | null;
	durationSec: number | null;
	hasVideo: boolean;
	hasAudio: boolean;
	codec: string | null;
	error?: string;
};

export type ProjectBundle = {
	projectDir: string;
	production: import('../../types/production').ProductionDocument;
	timeline: TimelineManifest;
	narrationPath: string | null;
	musicPath: string | null;
	wordsPath: string | null;
	sfxPaths: Record<string, string>;
};
