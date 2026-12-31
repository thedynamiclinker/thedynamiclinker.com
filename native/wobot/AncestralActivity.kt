package io.github.colonelpanic8.freefall

import android.content.Intent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CutCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.colonelpanic8.freefall.data.ThemeMode
import io.github.colonelpanic8.freefall.ui.FreefallTheme
import io.github.colonelpanic8.freefall.ui.LocalFreefallColors

// A standard activity in the game's back stack. The launcher activity remains
// singleTask. Both use the same controller, accounts, permissions and service.
class AncestralActivity : MainActivity()

internal fun Intent?.isAncestralEntry(): Boolean {
    val uri = this?.data ?: return false
    return action == Intent.ACTION_VIEW && uri.scheme == "wobot" && uri.encodedAuthority == "open" &&
        uri.encodedPath.isNullOrEmpty() && uri.fragment == null &&
        uri.queryParameterNames.all { it == "prompt" || it == "grug" || it == "panel" }
}

internal class GamePhone(val grug: MutableState<Boolean>, val back: () -> Unit)
internal val LocalGamePhone = staticCompositionLocalOf<GamePhone?> { null }

private val pixelFont = FontFamily(Font(R.font.jersey10))
private val corners = CutCornerShape(4.dp)
private val shapes = Shapes(corners, corners, corners, corners, corners)
private val mint = Color(0xFFB5E6C8)
private val peach = Color(0xFFEE986C)
private val ink = Color(0xFF18272A)
private val paper = Color(0xFFFFF3CF)

@Composable
internal fun MainActivity.WobotTheme(mode: ThemeMode, content: @Composable () -> Unit) {
    if (this !is AncestralActivity) {
        FreefallTheme(mode, content)
        return
    }
    val grug = rememberSaveable {
        mutableStateOf(when (intent.data?.getQueryParameter("grug")) {
            "0" -> false
            "1" -> true
            else -> getSharedPreferences("wobot", 0).getBoolean("grug", true)
        })
    }
    val game = remember { GamePhone(grug, ::finish) }
    FreefallTheme(mode) {
        val dark = LocalFreefallColors.current.isDark
        val base = MaterialTheme.colorScheme
        val colors = if (dark) base.copy(
            primary = mint, onPrimary = ink, primaryContainer = Color(0xFF2A5046), onPrimaryContainer = mint,
            secondary = paper, onSecondary = ink, tertiary = peach, background = ink, surface = ink,
            surfaceContainer = Color(0xFF263C3C), surfaceContainerHigh = Color(0xFF324746),
            surfaceContainerHighest = Color(0xFF3B5150), onSurface = paper, onBackground = paper,
            onSurfaceVariant = Color(0xFFCDDDD1), outline = Color(0xFF779C8B), outlineVariant = Color(0xFF50746C)
        ) else base.copy(
            primary = Color(0xFF185A49), onPrimary = paper, primaryContainer = mint, onPrimaryContainer = ink,
            secondary = ink, onSecondary = paper, tertiary = Color(0xFFAD4D1B),
            background = Color(0xFFFFF9E9), surface = Color(0xFFFFF9E9), surfaceContainer = Color(0xFFE5EFE0),
            surfaceContainerHigh = Color(0xFFD9EBD8), surfaceContainerHighest = mint,
            onSurface = ink, onBackground = ink, onSurfaceVariant = Color(0xFF38534A), outline = Color(0xFF51776A)
        )
        // Pixel headings and controls, system text for long replies, translations and sign-in codes.
        val type = MaterialTheme.typography
        val pixel = type.copy(
            headlineSmall = type.headlineSmall.copy(fontFamily = pixelFont, fontSize = 30.sp),
            titleLarge = type.titleLarge.copy(fontFamily = pixelFont, fontSize = 26.sp),
            titleMedium = type.titleMedium.copy(fontFamily = pixelFont, fontSize = 21.sp),
            labelLarge = type.labelLarge.copy(fontFamily = pixelFont, fontSize = 19.sp),
            labelMedium = type.labelMedium.copy(fontFamily = pixelFont, fontSize = 16.sp),
        )
        CompositionLocalProvider(LocalGamePhone provides game) {
            MaterialTheme(colorScheme = colors, typography = pixel, shapes = shapes, content = content)
        }
    }
}

@Composable
internal fun GameWordmark(game: GamePhone, speaking: Boolean, modifier: Modifier) {
    Row(
        modifier.heightIn(min = 48.dp).semantics(mergeDescendants = true) {
            contentDescription = "Back to Ancestral"
        }.clickable(role = Role.Button, onClick = game.back),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Canvas(Modifier.size(42.dp)) {
            val unit = (size.minDimension / 16).toInt().coerceAtLeast(1).toFloat()
            fun box(x: Int, y: Int, w: Int, h: Int, c: Color) {
                drawRect(c, Offset(x * unit, y * unit), Size(w * unit, h * unit))
            }
            box(7, 0, 2, 4, ink)
            box(7, 0, 2, 2, peach)
            box(2, 4, 12, 10, ink)
            box(1, 5, 14, 8, ink)
            box(3, 4, 10, 9, mint)
            box(2, 5, 12, 7, mint)
            box(3, 6, 10, 5, ink)
            for (x in listOf(0, 14)) box(x, 7, 2, 3, peach)
            for (x in listOf(5, 10)) {
                box(x, 7, 1, if (speaking) 1 else 3, paper)
                if (speaking) box(x - 1, 8, 3, 1, paper)
            }
            box(7, 11, 2, if (speaking) 2 else 1, peach)
            box(4, 13, 3, 1, mint)
            box(4, 14, 1, 1, mint)
        }
        Column {
            Text("Wobot", fontFamily = pixelFont, fontSize = 27.sp, lineHeight = 25.sp, maxLines = 1)
            Text("◀ Ancestral", fontFamily = pixelFont, fontSize = 17.sp, lineHeight = 18.sp,
                color = MaterialTheme.colorScheme.primary, maxLines = 1)
        }
    }
}
