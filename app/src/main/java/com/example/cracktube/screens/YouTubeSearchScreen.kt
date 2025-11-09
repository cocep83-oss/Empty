package com.example.cracktube.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.cracktube.model.YouTubeItem

@Composable
fun YouTubeSearchScreen(
    onVideoClick: (String) -> Unit
) {
    var searchQuery by remember { mutableStateOf("") }
    var searchResults by remember { mutableStateOf<List<YouTubeItem>>(emptyList()) }
    var isLoading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("YouTube Search") },
                actions = {
                    IconButton(
                        onClick = {
                            if (searchQuery.isNotBlank()) {
                                performSearch(searchQuery) { results, error ->
                                    if (error != null) {
                                        errorMessage = error
                                        searchResults = emptyList()
                                    } else {
                                        searchResults = results
                                        errorMessage = null
                                    }
                                    isLoading = false
                                }
                                isLoading = true
                            }
                        }
                    ) {
                        Icon(Icons.Default.Search, contentDescription = "Search")
                    }
                }
            )
        }
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
                .padding(16.dp)
        ) {
            TextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Enter video name") }
            )

            if (isLoading) {
                Text("Loading...")
            }

            errorMessage?.let {
                Text(
                    text = "Error: $it",
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(vertical = 16.dp)
                )
            }

            LazyColumn(
                contentPadding = PaddingValues(vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(searchResults) { item ->
                    VideoItemView(
                        item = item,
                        onVideoClick = { onVideoClick(item.id.videoId) }
                    )
                }
            }
        }
    }
}

@Composable
fun VideoItemView(
    item: YouTubeItem,
    onVideoClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onVideoClick() }
            .padding(8.dp)
    ) {
        AsyncImage(
            model = item.snippet.thumbnails.medium.url,
            contentDescription = item.snippet.title,
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxWidth(0.3f)
                .padding(8.dp)
        )

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(8.dp),
            verticalArrangement = Arrangement.Center
        ) {
            Text(
                text = item.snippet.title,
                fontWeight = FontWeight.Bold,
                maxLines = 2
            )
            Text(
                text = item.snippet.channelTitle,
                style = MaterialTheme.typography.bodySmall
            )
        }
    }
}

private fun performSearch(
    query: String,
    onResult: (List<YouTubeItem>, String?) -> Unit
) {
    onResult(emptyList(), null)
}
