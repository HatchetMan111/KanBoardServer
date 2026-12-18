<?php

namespace Kanboard\Plugin\ModernUI;

use Kanboard\Core\Plugin\Base;
use Kanboard\Core\Security\Role;

/**
 * ModernUI – moderne Oberfläche für Kanboard
 *
 * Ergänzt Kanboard um eine eigenständige, moderne Single-Page-UI unter /modern,
 * ohne die klassische Oberfläche zu verändern. Authentifizierung und Rechte
 * laufen über die Kanboard-Session bzw. -Modelle.
 */
class Plugin extends Base
{
    public function initialize()
    {
        // Routen der modernen UI (Plugin-Controller: \Kanboard\Plugin\ModernUI\Controller\*)
        $this->route->addRoute('modern', 'ModernController', 'show', 'ModernUI');
        $this->route->addRoute('modern/login', 'ModernController', 'login', 'ModernUI');
        $this->route->addRoute('modern/logout', 'ModernController', 'logout', 'ModernUI');
        $this->route->addRoute('modern/api', 'ModernApiController', 'handle', 'ModernUI');

        // Login-Seite der modernen UI muss ohne Anmeldung erreichbar sein
        $this->container['applicationAccessMap']->add(
            'ModernController',
            ['show', 'login', 'logout'],
            Role::APP_PUBLIC
        );
    }

    public function getPluginName()
    {
        return 'ModernUI';
    }

    public function getPluginDescription()
    {
        return 'Moderne Kanban-Oberfläche für Kanboard (/modern) mit Dashboard, Drag-and-Drop-Board, Aufgaben-Drawer, Dark Mode und responsivem Layout.';
    }

    public function getPluginAuthor()
    {
        return 'LichtValley';
    }

    public function getPluginVersion()
    {
        return '1.0.0';
    }

    public function getPluginHomepage()
    {
        return 'https://github.com/HatchetMan111/KanBoardServer';
    }

    public function getCompatibleVersion()
    {
        return '>=1.2.0';
    }
}
