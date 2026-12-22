// Queues one deployment. APP_NAME and SHA are required; ROLLBACK=1 reuses the image already built for SHA.
$app = App\Models\Application::where('name', getenv('APP_NAME'))->firstOrFail();
$uuid = (string) new Visus\Cuid2\Cuid2;
$result = queue_application_deployment(application: $app, deployment_uuid: $uuid, commit: getenv('SHA'), rollback: getenv('ROLLBACK') === '1', no_questions_asked: true);
echo 'deployment='.($result['deployment_uuid'] ?? $uuid).' '.($result['status'] ?? '');
