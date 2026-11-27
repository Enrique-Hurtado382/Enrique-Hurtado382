package com.enriquehurtado.lienzoia.ui

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.enriquehurtado.lienzoia.AppGraph
import com.enriquehurtado.lienzoia.ui.editor.TextEditorScreen
import kotlinx.coroutines.flow.MutableStateFlow

private data class Tab(val route: String, val label: String, val icon: ImageVector)

private val tabs = listOf(
    Tab("create", "Crear", Icons.Outlined.AutoAwesome),
    Tab("history", "Historial", Icons.Outlined.PhotoLibrary),
    Tab("settings", "Ajustes", Icons.Outlined.Settings),
)

@Composable
fun LienzoNavHost(openImage: MutableStateFlow<String?>) {
    val nav = rememberNavController()
    val createVm: CreateViewModel = viewModel()
    val start = remember {
        if (AppGraph.settings.current.setupDone && AppGraph.models.allReady()) "create" else "setup"
    }
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    val showBar = tabs.any { it.route == route }

    LaunchedEffect(Unit) {
        openImage.collect { id ->
            if (id != null && AppGraph.history.get(id) != null && nav.currentDestination?.route != "setup") {
                nav.navigate("detail/$id")
                openImage.value = null
            }
        }
    }

    Scaffold(
        contentWindowInsets = WindowInsets(0),
        bottomBar = {
            if (showBar) {
                NavigationBar {
                    tabs.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = { nav.switchTab(tab.route) },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = start, modifier = Modifier.padding(padding)) {
            composable("setup") {
                SetupScreen(onDone = {
                    nav.navigate("create") { popUpTo("setup") { inclusive = true } }
                })
            }
            composable("create") {
                CreateScreen(vm = createVm, onOpenImage = { nav.navigate("detail/$it") })
            }
            composable("history") {
                HistoryScreen(onOpen = { nav.navigate("detail/$it") })
            }
            composable("settings") {
                SettingsScreen(onRedownload = {
                    nav.navigate("setup") { popUpTo("create") { inclusive = true } }
                })
            }
            composable("detail/{id}") { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                DetailScreen(
                    id = id,
                    onBack = { nav.popBackStack() },
                    onOpenImage = { nav.navigate("detail/$it") },
                    onEdit = { nav.navigate("editor/$it") },
                    onReuse = { e ->
                        createVm.reuse(e)
                        nav.switchTab("create")
                    },
                )
            }
            composable("editor/{id}") { entry ->
                val id = entry.arguments?.getString("id").orEmpty()
                TextEditorScreen(
                    imageId = id,
                    onBack = { nav.popBackStack() },
                    onSaved = { newId ->
                        nav.popBackStack()
                        nav.navigate("detail/$newId")
                    },
                )
            }
        }
    }
}

private fun NavHostController.switchTab(route: String) {
    navigate(route) {
        // "create" es siempre la raíz una vez terminada la preparación inicial.
        popUpTo("create") { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}
