package com.example.cracktube.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class YouTubeSearchResponse(
    val items: List<YouTubeItem> = emptyList(),
    val error: YouTubeError? = null
)

@Serializable
data class YouTubeItem(
    val kind: String = "",
    val etag: String = "",
    val id: YouTubeId = YouTubeId(),
    val snippet: YouTubeSnippet = YouTubeSnippet()
)

@Serializable
data class YouTubeId(
    val kind: String = "",
    val videoId: String = ""
)

@Serializable
data class YouTubeSnippet(
    val publishedAt: String = "",
    val title: String = "",
    val description: String = "",
    val thumbnails: YouTubeThumbnails = YouTubeThumbnails(),
    val channelTitle: String = ""
)

@Serializable
data class YouTubeThumbnails(
    val default: YouTubeThumbnail = YouTubeThumbnail(),
    val medium: YouTubeThumbnail = YouTubeThumbnail(),
    val high: YouTubeThumbnail = YouTubeThumbnail()
)

@Serializable
data class YouTubeThumbnail(
    val url: String = "",
    val width: Int = 0,
    val height: Int = 0
)

@Serializable
data class YouTubeError(
    val code: Int = 0,
    val message: String = ""
)
