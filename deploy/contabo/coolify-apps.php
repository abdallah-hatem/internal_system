// Creates or updates the three Coolify applications. Run on the server as root:
//   docker exec -e ALIAS_SUFFIX= coolify php artisan tinker --execute "$(cat coolify-apps.php)"
// ALIAS_SUFFIX=-next keeps new containers off the live names until they are checked.
// Secrets stay in the root-owned /opt/sf files and are mounted; none are stored in Coolify.
// No domain is set: sf-gate remains the only public way in.
$suffix = (string) getenv('ALIAS_SUFFIX');
$service = App\Models\Service::where('name', 'sf-gateway')->firstOrFail();
$network = App\Models\StandaloneDocker::firstOrCreate(['server_id' => 0, 'network' => 'sf-review'], ['name' => 'sf-review']);
$media = 'https://media.sfmotostore.com';
$ui = fn ($app, $host) => ['APP' => $app, 'NEXT_PUBLIC_API_URL' => "https://$host/api/v1", 'NEXT_PUBLIC_SITE_URL' => 'https://sfmotostore.com', 'NEXT_PUBLIC_MEDIA_URL' => $media];
$next = 'server.js';
$apps = [
    'sf-api' => ['description' => 'S&F API', 'target' => 'api', 'port' => 3001, 'alias' => 'sf-api', 'keys' => 'api.env', 'run' => 'dist/src/main.js', 'build' => []],
    'sf-shop' => ['description' => 'S&F Moto store (sfmotostore.com)', 'target' => 'ui', 'port' => 3000, 'alias' => 'sf-site', 'keys' => 'site.env', 'run' => $next, 'build' => $ui('site', 'sfmotostore.com')],
    'sf-office' => ['description' => 'S&F office (admin.sfmotostore.com)', 'target' => 'ui', 'port' => 3000, 'alias' => 'sf-web', 'keys' => null, 'run' => $next, 'build' => $ui('web', 'admin.sfmotostore.com')],
];
foreach ($apps as $name => $spec) {
    $app = App\Models\Application::where('name', $name)->where('environment_id', $service->environment_id)->first() ?? new App\Models\Application;
    $app->forceFill([
        'name' => $name, 'description' => $spec['description'], 'environment_id' => $service->environment_id,
        'git_repository' => 'abdallah-hatem/internal_system', 'git_branch' => 'prod', 'git_commit_sha' => 'HEAD',
        'source_id' => 0, 'source_type' => App\Models\GithubApp::class,
        'destination_id' => $network->id, 'destination_type' => $network->getMorphClass(),
        'build_pack' => 'dockerfile', 'base_directory' => '/', 'dockerfile_location' => '/deploy/contabo/Dockerfile',
        'dockerfile_target_build' => $spec['target'], 'ports_exposes' => (string) $spec['port'],
        'custom_docker_run_options' => '--entrypoint "node '.($spec['keys'] ? '--env-file=/run/keys ' : '').$spec['run'].'"',
        'health_check_enabled' => true, 'health_check_type' => 'cmd', 'health_check_command' => "node /run/health.mjs {$spec['port']}".($name === 'sf-api' ? ' /api/v1/public/shop/config' : ''),
        'health_check_interval' => 5, 'health_check_timeout' => 5, 'health_check_retries' => 20, 'health_check_start_period' => 10,
    ]);
    $app->custom_network_aliases = $spec['alias'].$suffix;
    $app->save();
    $app->refresh();
    if ($app->fqdn) { $app->fqdn = null; $app->save(); }
    // Releases start from release.sh after CI, never from a push. Only the running image is kept (owner 2026-12-22).
    $app->settings->forceFill(['is_auto_deploy_enabled' => false, 'is_preview_deployments_enabled' => false, 'docker_images_to_keep' => 0])->save();
    $mounts = [['sf-health-'.$name, '/run/health.mjs', '/opt/sf/health.mjs']];
    if ($spec['keys']) $mounts[] = ['sf-keys-'.$name, '/run/keys', '/opt/sf/'.$spec['keys']];
    if ($name === 'sf-api') $mounts[] = [$service->uuid.'_sf-uploads', '/srv/apps/api/uploads', null];
    foreach ($mounts as [$volume, $path, $host]) {
        App\Models\LocalPersistentVolume::updateOrCreate(
            ['resource_id' => $app->id, 'resource_type' => $app->getMorphClass(), 'mount_path' => $path],
            ['name' => $volume, 'host_path' => $host]);
    }
    foreach ($spec['build'] as $key => $value) {
        App\Models\EnvironmentVariable::updateOrCreate(
            ['key' => $key, 'resourceable_type' => $app->getMorphClass(), 'resourceable_id' => $app->id, 'is_preview' => false],
            ['value' => $value, 'is_buildtime' => true, 'is_runtime' => $key !== 'APP', 'is_literal' => true]);
    }
    echo "$name {$app->uuid}\n";
}
