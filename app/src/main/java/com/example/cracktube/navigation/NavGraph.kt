package com.example.cracktube.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import com.example.cracktube.screens.YouTubePlayerScreen
import com.example.cracktube.screens.YouTubeSearchScreen

@Composable
fun NavGraph(navController: NavHostController) {
    NavHost(
        navController = navController,
        startDestination = "YoutubeSearch"
    ) {
        composable("YoutubeSearch") {
            YouTubeSearchScreen(
                onVideoClick = { videoId ->
                    navController.navigate("YoutubePlayer/$videoId")
                }
            )
        }
        composable(
            route = "YoutubePlayer/{videoId}",
            arguments = listOf(
                navArgument("videoId") {
                    type = NavType.StringType
                }
            )
        ) { backStackEntry ->
            val videoId = backStackEntry.arguments?.getString("videoId") ?: ""
            YouTubePlayerScreen(
                videoId = videoId,
                onBackClick = {
                    navController.popBackStack()
                }
            )
        }
    }
}
