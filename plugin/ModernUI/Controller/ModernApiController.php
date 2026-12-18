<?php

namespace Kanboard\Plugin\ModernUI\Controller;

use Kanboard\Controller\BaseController;
use Kanboard\Core\Security\Role;
use Kanboard\Model\ColumnModel;
use Kanboard\Model\ProjectModel;
use Kanboard\Model\SwimlaneModel;
use Kanboard\Model\TaskModel;

/**
 * JSON-API der ModernUI. Läuft innerhalb der Kanboard-Session (Rechte werden
 * über die Kanboard-Modelle/Helper geprüft) und schützt alle Schreibaktionen
 * mit dem reusable CSRF-Token der Session (Header X-CSRF-Token).
 */
class ModernApiController extends BaseController
{
    public function handle()
    {
        try {
            $action = (string) ($_GET['action'] ?? '');
            $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

            if ($method === 'POST') {
                if (! $this->csrfValid()) {
                    $this->respond(['ok' => false, 'error' => 'CSRF-Token ungültig – bitte Seite neu laden.'], 403);
                }
                $input = $this->jsonInput();
            } else {
                $input = [];
            }

            switch ($action) {
                case 'bootstrap':
                    $this->respond($this->bootstrap());
                    break;
                case 'project':
                    $this->respond($this->projectDetail());
                    break;
                case 'task':
                    $this->respond($this->taskDetail());
                    break;
                case 'task.create':
                    $this->respond($this->taskCreate($input));
                    break;
                case 'task.update':
                    $this->respond($this->taskUpdate($input));
                    break;
                case 'task.move':
                    $this->respond($this->taskMove($input));
                    break;
                case 'task.status':
                    $this->respond($this->taskStatus($input));
                    break;
                case 'task.delete':
                    $this->respond($this->taskDelete($input));
                    break;
                case 'comment.create':
                    $this->respond($this->commentCreate($input));
                    break;
                case 'comment.delete':
                    $this->respond($this->commentDelete($input));
                    break;
                case 'subtask.create':
                    $this->respond($this->subtaskCreate($input));
                    break;
                case 'subtask.toggle':
                    $this->respond($this->subtaskToggle($input));
                    break;
                case 'subtask.delete':
                    $this->respond($this->subtaskDelete($input));
                    break;
                case 'column.create':
                    $this->respond($this->columnCreate($input));
                    break;
                case 'column.update':
                    $this->respond($this->columnUpdate($input));
                    break;
                case 'column.delete':
                    $this->respond($this->columnDelete($input));
                    break;
                case 'project.create':
                    $this->respond($this->projectCreate($input));
                    break;
                default:
                    $this->respond(['ok' => false, 'error' => 'Unbekannte Aktion.'], 404);
            }
        } catch (\Throwable $e) {
            $this->respond(['ok' => false, 'error' => 'Serverfehler: ' . $e->getMessage()], 500);
        }
    }

    // ── Daten für Dashboard & Sidebar ───────────────────────────────────────
    protected function bootstrap(): array
    {
        $uid = (int) $this->userSession->getId();
        $isAdmin = $this->userSession->isAdmin();

        $projectIds = $isAdmin
            ? $this->projectModel->getAllIds()
            : $this->projectPermissionModel->getActiveProjectIds($uid);
        $projectIds = array_map('intval', $projectIds);
        $projects = $projectIds ? $this->projectModel->getAllByIds($projectIds) : [];

        $stats = [];
        foreach ($projects as $p) {
            $stats[(int) $p['id']] = [
                'open' => 0,
                'closed' => 0,
                'overdue' => 0,
                'my_open' => 0,
                'last_activity' => (int) ($p['last_modified'] ?? 0),
            ];
        }

        $today = strtotime('today');
        $myTasks = [];
        $allTasks = [];
        if ($projects) {
            $allTasks = $this->taskFinderModel->getExtendedQuery()
                ->in(TaskModel::TABLE . '.project_id', array_column($projects, 'id'))
                ->findAll();
        }

        foreach ($allTasks as $t) {
            $pid = (int) $t['project_id'];
            if (! isset($stats[$pid])) {
                continue;
            }
            $open = (int) $t['is_active'] === 1;
            $due = (int) $t['date_due'];
            if ($open) {
                $stats[$pid]['open']++;
                if ($due > 0 && $due < $today) {
                    $stats[$pid]['overdue']++;
                }
                if ((int) $t['owner_id'] === $uid) {
                    $stats[$pid]['my_open']++;
                    $myTasks[] = [
                        'id' => (int) $t['id'],
                        'title' => (string) $t['title'],
                        'project_id' => $pid,
                        'project_name' => (string) $t['project_name'],
                        'column_id' => (int) $t['column_id'],
                        'column_name' => (string) ($t['column_name'] ?? ''),
                        'color_id' => (string) ($t['color_id'] ?? ''),
                        'category_name' => (string) ($t['category_name'] ?? ''),
                        'category_color_id' => (string) ($t['category_color_id'] ?? ''),
                        'date_due' => $due,
                        'date_modification' => (int) $t['date_modification'],
                        'reference' => (string) ($t['reference'] ?? ''),
                        'is_active' => 1,
                    ];
                }
            } else {
                $stats[$pid]['closed']++;
            }
            $stats[$pid]['last_activity'] = max($stats[$pid]['last_activity'], (int) $t['date_modification']);
        }

        usort($myTasks, function ($a, $b) {
            $da = $a['date_due'] > 0 ? $a['date_due'] : PHP_INT_MAX;
            $db = $b['date_due'] > 0 ? $b['date_due'] : PHP_INT_MAX;
            if ($da !== $db) {
                return $da <=> $db;
            }
            return $b['date_modification'] <=> $a['date_modification'];
        });

        $projectsOut = [];
        foreach ($projects as $p) {
            $pid = (int) $p['id'];
            $st = $stats[$pid];
            $projectsOut[] = [
                'id' => $pid,
                'name' => (string) $p['name'],
                'description' => (string) ($p['description'] ?? ''),
                'identifier' => (string) ($p['identifier'] ?? ''),
                'is_active' => (int) $p['is_active'],
                'is_private' => (int) ($p['is_private'] ?? 0),
                'owner_id' => (int) ($p['owner_id'] ?? 0),
                'last_modified' => (int) ($p['last_modified'] ?? 0),
                'open_tasks' => $st['open'],
                'closed_tasks' => $st['closed'],
                'total_tasks' => $st['open'] + $st['closed'],
                'overdue_tasks' => $st['overdue'],
                'my_open_tasks' => $st['my_open'],
                'last_activity' => $st['last_activity'],
            ];
        }

        $sessionUser = $this->userSession->getAll();
        $role = (string) ($sessionUser['role'] ?? '');

        return [
            'ok' => true,
            'user' => [
                'id' => $uid,
                'username' => (string) ($sessionUser['username'] ?? ''),
                'name' => (string) (($sessionUser['name'] ?? '') !== '' ? $sessionUser['name'] : ($sessionUser['username'] ?? '')),
                'role' => $role,
                'isAdmin' => $isAdmin,
            ],
            'csrf' => $this->token->getReusableCSRFToken(),
            'appVersion' => defined('APP_VERSION') ? APP_VERSION : '',
            'projects' => $projectsOut,
            'my_tasks' => $myTasks,
            'permissions' => [
                'canCreateProject' => $this->helper->user->hasAccess('ProjectCreationController', 'create'),
                'canCreatePrivateProject' => $this->configModel->get('disable_private_project', 0) != 1
                    && $this->helper->user->hasAccess('ProjectCreationController', 'createPrivate'),
            ],
        ];
    }

    // ── Projekt + Board ─────────────────────────────────────────────────────
    protected function projectDetail(): array
    {
        $pid = (int) ($_GET['project_id'] ?? 0);
        $project = $this->projectModel->getById($pid);
        if (empty($project) || ! $this->projectPermissionModel->isUserAllowed($pid, (int) $this->userSession->getId())) {
            $this->respond(['ok' => false, 'error' => 'Projekt nicht gefunden oder keine Berechtigung.'], 404);
        }

        $columns = $this->columnModel->getAllWithOpenedTaskCount($pid);
        usort($columns, fn($a, $b) => ((int) $a['position'] <=> (int) $b['position']) ?: ((int) $a['id'] <=> (int) $b['id']));
        $columnsOut = array_map(function ($c) {
            return [
                'id' => (int) $c['id'],
                'title' => (string) $c['title'],
                'description' => (string) ($c['description'] ?? ''),
                'task_limit' => (int) ($c['task_limit'] ?? 0),
                'position' => (int) $c['position'],
                'nb_open_tasks' => (int) ($c['nb_open_tasks'] ?? 0),
            ];
        }, $columns);

        $swimlanes = $this->swimlaneModel->getAllByStatus($pid, SwimlaneModel::ACTIVE);
        usort($swimlanes, fn($a, $b) => ((int) $a['position'] <=> (int) $b['position']) ?: ((int) $a['id'] <=> (int) $b['id']));
        $swimlanesOut = array_map(function ($s) {
            return [
                'id' => (int) $s['id'],
                'name' => (string) $s['name'],
                'description' => (string) ($s['description'] ?? ''),
                'position' => (int) ($s['position'] ?? 0),
            ];
        }, $swimlanes);

        $rows = $this->taskFinderModel->getExtendedQuery()
            ->eq(TaskModel::TABLE . '.project_id', $pid)
            ->eq(TaskModel::TABLE . '.is_active', TaskModel::STATUS_OPEN)
            ->asc(TaskModel::TABLE . '.position')
            ->asc(TaskModel::TABLE . '.id')
            ->findAll();

        $ids = array_map('intval', array_column($rows, 'id'));
        $tagMap = $ids ? $this->taskTagModel->getTagsByTaskIds($ids) : [];
        $tasks = [];
        foreach ($rows as $t) {
            $tid = (int) $t['id'];
            $tags = [];
            if (isset($tagMap[$tid]) && is_array($tagMap[$tid])) {
                foreach ($tagMap[$tid] as $tag) {
                    $tags[] = [
                        'id' => (int) $tag['id'],
                        'name' => (string) $tag['name'],
                        'color_id' => (string) ($tag['color_id'] ?? ''),
                    ];
                }
            }
            $tasks[] = [
                'id' => $tid,
                'reference' => (string) ($t['reference'] ?? ''),
                'title' => (string) $t['title'],
                'description' => (string) ($t['description'] ?? ''),
                'date_creation' => (int) $t['date_creation'],
                'date_modification' => (int) $t['date_modification'],
                'date_due' => (int) $t['date_due'],
                'color_id' => (string) ($t['color_id'] ?? ''),
                'project_id' => $pid,
                'column_id' => (int) $t['column_id'],
                'swimlane_id' => (int) $t['swimlane_id'],
                'owner_id' => (int) $t['owner_id'],
                'creator_id' => (int) $t['creator_id'],
                'position' => (int) $t['position'],
                'is_active' => (int) $t['is_active'],
                'category_id' => (int) ($t['category_id'] ?? 0),
                'category_name' => (string) ($t['category_name'] ?? ''),
                'category_color_id' => (string) ($t['category_color_id'] ?? ''),
                'owner_name' => (string) (($t['assignee_name'] ?? '') !== '' ? $t['assignee_name'] : ($t['assignee_username'] ?? '')),
                'owner_username' => (string) ($t['assignee_username'] ?? ''),
                'nb_comments' => (int) ($t['nb_comments'] ?? 0),
                'nb_files' => (int) ($t['nb_files'] ?? 0),
                'nb_subtasks' => (int) ($t['nb_subtasks'] ?? 0),
                'nb_completed_subtasks' => (int) ($t['nb_completed_subtasks'] ?? 0),
                'tags' => $tags,
            ];
        }

        return [
            'ok' => true,
            'project' => $this->formatProject($project),
            'columns' => $columnsOut,
            'swimlanes' => $swimlanesOut,
            'tasks' => $tasks,
            'categories' => $this->categories($pid),
            'users' => $this->assignableUsers($pid),
            'colors' => $this->colorModel->getList(),
            'permissions' => $this->projectPermissions($pid),
        ];
    }

    // ── Aufgaben-Detail ─────────────────────────────────────────────────────
    protected function taskDetail(): array
    {
        $taskId = (int) ($_GET['task_id'] ?? 0);
        $details = $this->taskFinderModel->getDetails($taskId);
        if (empty($details)) {
            $this->respond(['ok' => false, 'error' => 'Aufgabe nicht gefunden.'], 404);
        }
        $pid = (int) $details['project_id'];
        if (! $this->projectPermissionModel->isUserAllowed($pid, (int) $this->userSession->getId())) {
            $this->respond(['ok' => false, 'error' => 'Keine Berechtigung für diese Aufgabe.'], 403);
        }

        $task = $this->formatTaskDetail($details);
        $task['tags'] = $this->taskTags($taskId);
        $task['subtasks'] = $this->subtaskList($taskId);
        $task['comments'] = $this->filteredComments($taskId);

        $project = $this->projectModel->getById($pid);
        $permissions = $this->projectPermissions($pid);
        $permissions['canUpdateTask'] = $this->helper->projectRole->canUpdateTask($details);
        $permissions['canRemoveTask'] = $this->helper->projectRole->canRemoveTask($details);
        $permissions['canChangeAssignee'] = $this->helper->projectRole->canChangeAssignee($details);
        $permissions['canChangeStatus'] = $this->helper->projectRole->canChangeTaskStatusInColumn($pid, (int) $details['column_id'])
            || $this->helper->projectRole->canUpdateTask($details);

        $columns = $this->columnModel->getAll($pid);
        usort($columns, fn($a, $b) => ((int) $a['position'] <=> (int) $b['position']) ?: ((int) $a['id'] <=> (int) $b['id']));
        $swimlanes = $this->swimlaneModel->getAllByStatus($pid, SwimlaneModel::ACTIVE);
        usort($swimlanes, fn($a, $b) => ((int) $a['position'] <=> (int) $b['position']) ?: ((int) $a['id'] <=> (int) $b['id']));

        return [
            'ok' => true,
            'task' => $task,
            'project' => $this->formatProject($project),
            'columns' => array_map(fn($c) => ['id' => (int) $c['id'], 'title' => (string) $c['title'], 'position' => (int) $c['position']], $columns),
            'swimlanes' => array_map(fn($s) => ['id' => (int) $s['id'], 'name' => (string) $s['name'], 'position' => (int) ($s['position'] ?? 0)], $swimlanes),
            'categories' => $this->categories($pid),
            'users' => $this->assignableUsers($pid),
            'colors' => $this->colorModel->getList(),
            'permissions' => $permissions,
            'role' => (string) $this->helper->projectRole->getProjectUserRole($pid),
        ];
    }

    // ── Aufgaben-Aktionen ───────────────────────────────────────────────────
    protected function taskCreate(array $input): array
    {
        $pid = (int) ($input['project_id'] ?? 0);
        $this->requireProjectAccess($pid);
        $columnId = (int) ($input['column_id'] ?? 0);
        $column = $this->columnModel->getById($columnId);
        if (empty($column) || (int) $column['project_id'] !== $pid) {
            return ['ok' => false, 'error' => 'Ungültige Spalte.'];
        }
        if (! $this->helper->projectRole->canCreateTaskInColumn($pid, $columnId)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Anlegen von Aufgaben in dieser Spalte.'];
        }

        $title = trim((string) ($input['title'] ?? ''));
        if ($title === '') {
            return ['ok' => false, 'error' => 'Bitte einen Titel eingeben.'];
        }

        $swimlaneId = (int) ($input['swimlane_id'] ?? 0);
        if ($swimlaneId <= 0) {
            $swimlaneId = (int) $this->swimlaneModel->getFirstActiveSwimlaneId($pid);
        }

        $colorId = trim((string) ($input['color_id'] ?? ''));
        if ($colorId === '') {
            $colorId = (string) $this->colorModel->getDefaultColor();
        }

        $tags = $this->cleanTags($input['tags'] ?? []);

        $values = [
            'title' => $title,
            'project_id' => $pid,
            'column_id' => $columnId,
            'swimlane_id' => $swimlaneId,
            'description' => (string) ($input['description'] ?? ''),
            'owner_id' => (int) ($input['owner_id'] ?? 0),
            'creator_id' => (int) $this->userSession->getId(),
            'category_id' => (int) ($input['category_id'] ?? 0),
            'date_due' => trim((string) ($input['date_due'] ?? '')),
            'color_id' => $colorId,
            'tags' => $tags,
        ];

        list($valid, $errors) = $this->taskValidator->validateCreation($values);
        if (! $valid) {
            return ['ok' => false, 'error' => $this->errorsToString($errors)];
        }

        $taskId = $this->taskCreationModel->create($values);
        if (! $taskId) {
            return ['ok' => false, 'error' => 'Aufgabe konnte nicht angelegt werden.'];
        }

        return ['ok' => true, 'task_id' => (int) $taskId];
    }

    protected function taskUpdate(array $input): array
    {
        $taskId = (int) ($input['task_id'] ?? 0);
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $pid = (int) $task['project_id'];
        $this->requireProjectAccess($pid);
        if (! $this->helper->projectRole->canUpdateTask($task)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Bearbeiten dieser Aufgabe.'];
        }

        $values = ['id' => $taskId];

        if (array_key_exists('title', $input)) {
            $title = trim((string) $input['title']);
            if ($title === '') {
                return ['ok' => false, 'error' => 'Der Titel darf nicht leer sein.'];
            }
            $values['title'] = $title;
        }
        if (array_key_exists('description', $input)) {
            $values['description'] = (string) $input['description'];
        }
        if (array_key_exists('owner_id', $input)) {
            $ownerId = (int) $input['owner_id'];
            if ($ownerId !== (int) $task['owner_id'] && ! $this->helper->projectRole->canChangeAssignee($task)) {
                return ['ok' => false, 'error' => 'Keine Berechtigung zum Ändern des Zuständigen.'];
            }
            $values['owner_id'] = $ownerId;
        }
        if (array_key_exists('category_id', $input)) {
            $values['category_id'] = (int) $input['category_id'];
        }
        if (array_key_exists('color_id', $input)) {
            $values['color_id'] = (string) $input['color_id'];
        }
        if (array_key_exists('date_due', $input)) {
            $values['date_due'] = trim((string) $input['date_due']);
        }
        if (array_key_exists('reference', $input)) {
            $values['reference'] = trim((string) $input['reference']);
        }
        if (array_key_exists('tags', $input)) {
            $values['tags'] = $this->cleanTags($input['tags']);
        }

        list($valid, $errors) = $this->taskValidator->validateApiModification($values);
        if (! $valid) {
            return ['ok' => false, 'error' => $this->errorsToString($errors)];
        }

        $result = $this->taskModificationModel->update($values);
        if (! $result) {
            return ['ok' => false, 'error' => 'Änderungen konnten nicht gespeichert werden.'];
        }

        $fresh = $this->taskFinderModel->getById($taskId);
        return ['ok' => true, 'task' => $this->formatTaskDetail(array_merge($task, $fresh))];
    }

    protected function taskMove(array $input): array
    {
        $pid = (int) ($input['project_id'] ?? 0);
        $taskId = (int) ($input['task_id'] ?? 0);
        $columnId = (int) ($input['column_id'] ?? 0);
        $swimlaneId = (int) ($input['swimlane_id'] ?? 0);
        $position = (int) ($input['position'] ?? 1);

        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task) || (int) $task['project_id'] !== $pid) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess($pid);

        $column = $this->columnModel->getById($columnId);
        if (empty($column) || (int) $column['project_id'] !== $pid) {
            return ['ok' => false, 'error' => 'Ungültige Ziel-Spalte.'];
        }
        $swimlane = $this->swimlaneModel->getById($swimlaneId);
        if (empty($swimlane) || (int) $swimlane['project_id'] !== $pid) {
            return ['ok' => false, 'error' => 'Ungültige Swimlane.'];
        }
        if ($position <= 0) {
            // Ans Ende der Zielspalte einsortieren
            $position = $this->taskFinderModel->countByColumnAndSwimlaneId($pid, $columnId, $swimlaneId) + 1;
        }
        if (! $this->helper->projectRole->canMoveTask($pid, (int) $task['column_id'], $columnId, (int) $task['owner_id'])) {
            return ['ok' => false, 'error' => 'Aufgabe darf nicht in diese Spalte verschoben werden.'];
        }
        if (! $this->helper->projectRole->isDraggable($task)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Verschieben.'];
        }

        $result = $this->taskPositionModel->movePosition($pid, $taskId, $columnId, $position, $swimlaneId, true, false);
        if (! $result) {
            return ['ok' => false, 'error' => 'Verschieben fehlgeschlagen.'];
        }
        return ['ok' => true];
    }

    protected function taskStatus(array $input): array
    {
        $taskId = (int) ($input['task_id'] ?? 0);
        $close = ! empty($input['close']);
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $pid = (int) $task['project_id'];
        $this->requireProjectAccess($pid);

        if ($close) {
            if (! $this->helper->projectRole->canChangeTaskStatusInColumn($pid, (int) $task['column_id'])) {
                return ['ok' => false, 'error' => 'Keine Berechtigung zum Abschließen.'];
            }
            $ok = $this->taskStatusModel->close($taskId);
        } else {
            if (! $this->helper->projectRole->canUpdateTask($task)) {
                return ['ok' => false, 'error' => 'Keine Berechtigung zum Wiederöffnen.'];
            }
            $ok = $this->taskStatusModel->open($taskId);
        }
        return ['ok' => (bool) $ok, 'is_active' => $close ? 0 : 1];
    }

    protected function taskDelete(array $input): array
    {
        $taskId = (int) ($input['task_id'] ?? 0);
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess((int) $task['project_id']);
        if (! $this->helper->projectRole->canRemoveTask($task)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Löschen dieser Aufgabe.'];
        }
        $ok = $this->taskModel->remove($taskId);
        return ['ok' => (bool) $ok];
    }

    // ── Kommentare ──────────────────────────────────────────────────────────
    protected function commentCreate(array $input): array
    {
        $taskId = (int) ($input['task_id'] ?? 0);
        $content = trim((string) ($input['content'] ?? ''));
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess((int) $task['project_id']);
        if ($content === '') {
            return ['ok' => false, 'error' => 'Kommentar darf nicht leer sein.'];
        }

        $values = [
            'task_id' => $taskId,
            'user_id' => (int) $this->userSession->getId(),
            'comment' => $content,
            'reference' => '',
            'visibility' => Role::APP_USER,
        ];
        list($valid, $errors) = $this->commentValidator->validateCreation($values);
        if (! $valid) {
            return ['ok' => false, 'error' => $this->errorsToString($errors)];
        }

        $commentId = $this->commentModel->create($values);
        if (! $commentId) {
            return ['ok' => false, 'error' => 'Kommentar konnte nicht gespeichert werden.'];
        }
        return ['ok' => true, 'comment_id' => (int) $commentId, 'comments' => $this->filteredComments($taskId)];
    }

    protected function commentDelete(array $input): array
    {
        $commentId = (int) ($input['comment_id'] ?? 0);
        $comment = $this->commentModel->getById($commentId);
        if (empty($comment)) {
            return ['ok' => false, 'error' => 'Kommentar nicht gefunden.'];
        }
        $task = $this->taskFinderModel->getById((int) $comment['task_id']);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess((int) $task['project_id']);
        $uid = (int) $this->userSession->getId();
        if ((int) $comment['user_id'] !== $uid && ! $this->userSession->isAdmin()) {
            return ['ok' => false, 'error' => 'Nur eigene Kommentare können gelöscht werden.'];
        }
        $this->commentModel->remove($commentId);
        return ['ok' => true, 'comments' => $this->filteredComments((int) $comment['task_id'])];
    }

    // ── Teilaufgaben ────────────────────────────────────────────────────────
    protected function subtaskCreate(array $input): array
    {
        $taskId = (int) ($input['task_id'] ?? 0);
        $title = trim((string) ($input['title'] ?? ''));
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess((int) $task['project_id']);
        if (! $this->helper->projectRole->canUpdateTask($task)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Bearbeiten dieser Aufgabe.'];
        }
        if ($title === '') {
            return ['ok' => false, 'error' => 'Titel der Teilaufgabe fehlt.'];
        }

        $values = [
            'task_id' => $taskId,
            'title' => $title,
            'user_id' => 0,
            'time_estimated' => 0,
            'time_spent' => 0,
            'status' => 0,
        ];
        list($valid, $errors) = $this->subtaskValidator->validateCreation($values);
        if (! $valid) {
            return ['ok' => false, 'error' => $this->errorsToString($errors)];
        }

        $id = $this->subtaskModel->create($values);
        if (! $id) {
            return ['ok' => false, 'error' => 'Teilaufgabe konnte nicht angelegt werden.'];
        }
        return ['ok' => true, 'subtask_id' => (int) $id, 'subtasks' => $this->subtaskList($taskId)];
    }

    protected function subtaskToggle(array $input): array
    {
        $subtaskId = (int) ($input['subtask_id'] ?? 0);
        $done = ! empty($input['done']);
        $subtask = $this->subtaskModel->getById($subtaskId);
        if (empty($subtask)) {
            return ['ok' => false, 'error' => 'Teilaufgabe nicht gefunden.'];
        }
        $taskId = (int) $subtask['task_id'];
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess((int) $task['project_id']);
        if (! $this->helper->projectRole->canUpdateTask($task)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Bearbeiten dieser Aufgabe.'];
        }

        $ok = $this->subtaskModel->update([
            'id' => $subtaskId,
            'task_id' => $taskId,
            'status' => $done ? 2 : 0,
        ]);
        return ['ok' => (bool) $ok, 'subtasks' => $this->subtaskList($taskId)];
    }

    protected function subtaskDelete(array $input): array
    {
        $subtaskId = (int) ($input['subtask_id'] ?? 0);
        $subtask = $this->subtaskModel->getById($subtaskId);
        if (empty($subtask)) {
            return ['ok' => false, 'error' => 'Teilaufgabe nicht gefunden.'];
        }
        $taskId = (int) $subtask['task_id'];
        $task = $this->taskFinderModel->getById($taskId);
        if (empty($task)) {
            return ['ok' => false, 'error' => 'Aufgabe nicht gefunden.'];
        }
        $this->requireProjectAccess((int) $task['project_id']);
        if (! $this->helper->projectRole->canUpdateTask($task)) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Bearbeiten dieser Aufgabe.'];
        }
        $this->subtaskModel->remove($subtaskId);
        return ['ok' => true, 'subtasks' => $this->subtaskList($taskId)];
    }

    // ── Spalten ─────────────────────────────────────────────────────────────
    protected function columnCreate(array $input): array
    {
        $pid = (int) ($input['project_id'] ?? 0);
        $this->requireManager($pid);
        $title = trim((string) ($input['title'] ?? ''));
        if ($title === '') {
            return ['ok' => false, 'error' => 'Bitte einen Spaltentitel eingeben.'];
        }
        $id = $this->columnModel->create($pid, $title, 0, '');
        if (! $id) {
            return ['ok' => false, 'error' => 'Spalte konnte nicht angelegt werden.'];
        }
        return ['ok' => true, 'column_id' => (int) $id];
    }

    protected function columnUpdate(array $input): array
    {
        $columnId = (int) ($input['column_id'] ?? 0);
        $column = $this->columnModel->getById($columnId);
        if (empty($column)) {
            return ['ok' => false, 'error' => 'Spalte nicht gefunden.'];
        }
        $pid = (int) $column['project_id'];
        $this->requireManager($pid);

        $title = trim((string) ($input['title'] ?? $column['title']));
        if ($title === '') {
            return ['ok' => false, 'error' => 'Der Spaltentitel darf nicht leer sein.'];
        }
        $taskLimit = array_key_exists('task_limit', $input) ? max(0, (int) $input['task_limit']) : (int) ($column['task_limit'] ?? 0);
        $description = (string) ($column['description'] ?? '');
        $hide = (int) ($column['hide_in_dashboard'] ?? 0);

        $ok = $this->columnModel->update($columnId, $title, $taskLimit, $description, $hide);
        return ['ok' => (bool) $ok];
    }

    protected function columnDelete(array $input): array
    {
        $columnId = (int) ($input['column_id'] ?? 0);
        $column = $this->columnModel->getById($columnId);
        if (empty($column)) {
            return ['ok' => false, 'error' => 'Spalte nicht gefunden.'];
        }
        $pid = (int) $column['project_id'];
        $this->requireManager($pid);

        $nbTasks = $this->taskFinderModel->countByColumnId($pid, $columnId, [TaskModel::STATUS_OPEN, TaskModel::STATUS_CLOSED]);
        if ($nbTasks > 0) {
            return ['ok' => false, 'error' => 'Spalte enthält noch Aufgaben und kann nicht gelöscht werden.'];
        }
        $ok = $this->columnModel->remove($columnId);
        return ['ok' => (bool) $ok];
    }

    // ── Projekt anlegen ─────────────────────────────────────────────────────
    protected function projectCreate(array $input): array
    {
        $uid = (int) $this->userSession->getId();
        $name = trim((string) ($input['name'] ?? ''));
        $identifier = strtoupper(trim((string) ($input['identifier'] ?? '')));
        $description = trim((string) ($input['description'] ?? ''));
        $wantPrivate = ! empty($input['is_private']);

        if ($name === '') {
            return ['ok' => false, 'error' => 'Bitte einen Projektnamen eingeben.'];
        }
        if ($wantPrivate) {
            if ($this->configModel->get('disable_private_project', 0) == 1) {
                return ['ok' => false, 'error' => 'Private Projekte sind deaktiviert.'];
            }
            if (! $this->helper->user->hasAccess('ProjectCreationController', 'createPrivate')) {
                return ['ok' => false, 'error' => 'Keine Berechtigung für private Projekte.'];
            }
        } elseif (! $this->helper->user->hasAccess('ProjectCreationController', 'create')) {
            return ['ok' => false, 'error' => 'Keine Berechtigung zum Anlegen von Projekten.'];
        }

        $values = [
            'name' => $name,
            'description' => $description,
            'identifier' => $identifier,
            'is_private' => $wantPrivate ? 1 : 0,
        ];

        list($valid, $errors) = $this->projectValidator->validateCreation($values);
        if (! $valid) {
            return ['ok' => false, 'error' => $this->errorsToString($errors)];
        }

        $projectId = $this->projectModel->create($values, $uid, true);
        if (! $projectId) {
            return ['ok' => false, 'error' => 'Projekt konnte nicht angelegt werden.'];
        }
        $this->localizeDefaultColumns((int) $projectId);
        return ['ok' => true, 'project_id' => (int) $projectId];
    }

    // ── Helfer ──────────────────────────────────────────────────────────────
    protected function localizeDefaultColumns(int $projectId): void
    {
        $map = [
            'Backlog' => 'Backlog',
            'Ready' => 'Bereit',
            'Work in progress' => 'In Arbeit',
            'In Bearbeitung' => 'In Arbeit',
            'Done' => 'Erledigt',
            'Fertig' => 'Erledigt',
        ];
        $columns = $this->columnModel->getAll($projectId);
        usort($columns, fn($a, $b) => ((int) $a['position'] <=> (int) $b['position']) ?: ((int) $a['id'] <=> (int) $b['id']));
        foreach ($columns as $column) {
            $current = (string) $column['title'];
            if (isset($map[$current]) && $map[$current] !== $current) {
                $this->columnModel->update(
                    (int) $column['id'],
                    $map[$current],
                    (int) ($column['task_limit'] ?? 0),
                    (string) ($column['description'] ?? ''),
                    (int) ($column['hide_in_dashboard'] ?? 0)
                );
            }
        }
    }

    protected function requireProjectAccess(int $projectId): void
    {
        $uid = (int) $this->userSession->getId();
        if ($projectId <= 0 || ! $this->projectPermissionModel->isUserAllowed($projectId, $uid)) {
            $this->respond(['ok' => false, 'error' => 'Keine Berechtigung für dieses Projekt.'], 403);
        }
    }

    protected function requireManager(int $projectId): void
    {
        $this->requireProjectAccess($projectId);
        if (! $this->userSession->isAdmin() && ! $this->helper->projectRole->checkProjectAccess('ColumnController', 'add', $projectId)) {
            $this->respond(['ok' => false, 'error' => 'Nur Projektmanager dürfen Spalten bearbeiten.'], 403);
        }
    }

    protected function projectPermissions(int $projectId): array
    {
        $role = (string) $this->helper->projectRole->getProjectUserRole($projectId);
        $isAdmin = $this->userSession->isAdmin();
        return [
            'role' => $role,
            'isAdmin' => $isAdmin,
            'canCreateTask' => $this->helper->user->hasProjectAccess('TaskCreationController', 'show', $projectId),
            'canManageColumns' => $isAdmin || $this->helper->projectRole->checkProjectAccess('ColumnController', 'add', $projectId),
            'isManager' => $isAdmin || $role === Role::PROJECT_MANAGER,
        ];
    }

    protected function formatProject(array $p): array
    {
        return [
            'id' => (int) $p['id'],
            'name' => (string) $p['name'],
            'description' => (string) ($p['description'] ?? ''),
            'identifier' => (string) ($p['identifier'] ?? ''),
            'is_active' => (int) $p['is_active'],
            'is_private' => (int) ($p['is_private'] ?? 0),
            'owner_id' => (int) ($p['owner_id'] ?? 0),
            'last_modified' => (int) ($p['last_modified'] ?? 0),
        ];
    }

    protected function formatTaskDetail(array $t): array
    {
        return [
            'id' => (int) $t['id'],
            'reference' => (string) ($t['reference'] ?? ''),
            'title' => (string) $t['title'],
            'description' => (string) ($t['description'] ?? ''),
            'date_creation' => (int) ($t['date_creation'] ?? 0),
            'date_modification' => (int) ($t['date_modification'] ?? 0),
            'date_completed' => (int) ($t['date_completed'] ?? 0),
            'date_due' => (int) ($t['date_due'] ?? 0),
            'color_id' => (string) ($t['color_id'] ?? ''),
            'project_id' => (int) $t['project_id'],
            'column_id' => (int) $t['column_id'],
            'swimlane_id' => (int) $t['swimlane_id'],
            'owner_id' => (int) ($t['owner_id'] ?? 0),
            'creator_id' => (int) ($t['creator_id'] ?? 0),
            'position' => (int) ($t['position'] ?? 0),
            'is_active' => (int) ($t['is_active'] ?? 1),
            'category_id' => (int) ($t['category_id'] ?? 0),
            'category_name' => (string) ($t['category_name'] ?? ''),
            'category_color_id' => (string) ($t['category_color_id'] ?? ''),
            'owner_name' => (string) (($t['assignee_name'] ?? '') !== '' ? $t['assignee_name'] : ($t['assignee_username'] ?? '')),
            'owner_username' => (string) ($t['assignee_username'] ?? ''),
            'creator_username' => (string) ($t['creator_username'] ?? ''),
            'column_name' => (string) ($t['column_title'] ?? ''),
            'swimlane_name' => (string) ($t['swimlane_name'] ?? ''),
            'project_name' => (string) ($t['project_name'] ?? ''),
            'nb_comments' => (int) ($t['nb_comments'] ?? 0),
            'nb_files' => (int) ($t['nb_files'] ?? 0),
            'nb_subtasks' => (int) ($t['nb_subtasks'] ?? 0),
            'nb_completed_subtasks' => (int) ($t['nb_completed_subtasks'] ?? 0),
        ];
    }

    protected function taskTags(int $taskId): array
    {
        $tags = [];
        foreach ($this->taskTagModel->getTagsByTask($taskId) as $tag) {
            $tags[] = [
                'id' => (int) $tag['id'],
                'name' => (string) $tag['name'],
                'color_id' => (string) ($tag['color_id'] ?? ''),
            ];
        }
        return $tags;
    }

    protected function filteredComments(int $taskId): array
    {
        $comments = $this->commentModel->getAll($taskId);
        $userRole = $this->userSession->getRole();
        $out = [];
        foreach ($comments as $c) {
            if ($userRole === Role::APP_MANAGER && $c['visibility'] === Role::APP_ADMIN) {
                continue;
            }
            if ($userRole === Role::APP_USER && $c['visibility'] !== Role::APP_USER) {
                continue;
            }
            $out[] = [
                'id' => (int) $c['id'],
                'task_id' => (int) $c['task_id'],
                'user_id' => (int) $c['user_id'],
                'username' => (string) ($c['username'] ?? ''),
                'name' => (string) (($c['name'] ?? '') !== '' ? $c['name'] : ($c['username'] ?? '')),
                'comment' => (string) $c['comment'],
                'visibility' => (string) ($c['visibility'] ?? Role::APP_USER),
                'date_creation' => (int) $c['date_creation'],
                'date_modification' => (int) $c['date_modification'],
            ];
        }
        return $out;
    }

    protected function subtaskList(int $taskId): array
    {
        $out = [];
        foreach ($this->subtaskModel->getAll($taskId) as $s) {
            $out[] = [
                'id' => (int) $s['id'],
                'task_id' => (int) $s['task_id'],
                'user_id' => (int) ($s['user_id'] ?? 0),
                'title' => (string) $s['title'],
                'status' => (int) $s['status'],
                'position' => (int) ($s['position'] ?? 0),
                'status_name' => (string) ($s['status_name'] ?? ''),
            ];
        }
        return $out;
    }

    protected function assignableUsers(int $projectId): array
    {
        $users = [];
        foreach ($this->projectUserRoleModel->getAssignableUsers($projectId) as $id => $name) {
            $users[] = ['id' => (int) $id, 'name' => (string) $name];
        }
        return $users;
    }

    protected function categories(int $projectId): array
    {
        $out = [];
        foreach ($this->categoryModel->getAll($projectId) as $c) {
            $out[] = [
                'id' => (int) $c['id'],
                'name' => (string) $c['name'],
                'color_id' => (string) ($c['color_id'] ?? ''),
            ];
        }
        return $out;
    }

    protected function cleanTags($tags): array
    {
        if (! is_array($tags)) {
            return [];
        }
        $clean = [];
        foreach ($tags as $tag) {
            if (is_string($tag) || is_numeric($tag)) {
                $tag = trim((string) $tag);
                if ($tag !== '' && ! in_array($tag, $clean, true)) {
                    $clean[] = mb_substr($tag, 0, 64);
                }
            }
        }
        return array_slice($clean, 0, 20);
    }

    protected function errorsToString(array $errors): string
    {
        $messages = [];
        foreach ($errors as $field => $list) {
            foreach ((array) $list as $message) {
                if (is_string($message) && $message !== '') {
                    $messages[] = $message;
                }
            }
        }
        return implode(' ', $messages) ?: 'Ungültige Eingabe.';
    }

    protected function csrfValid(): bool
    {
        $token = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
        return $token !== '' && $this->token->validateReusableCSRFToken($token);
    }

    protected function jsonInput(): array
    {
        $raw = file_get_contents('php://input');
        if (! is_string($raw) || $raw === '') {
            return [];
        }
        $data = json_decode($raw, true);
        return is_array($data) ? $data : [];
    }

    protected function respond(array $payload, int $status = 200): void
    {
        $this->response->json($payload, $status);
        exit;
    }
}
