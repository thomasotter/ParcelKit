package app.parcelkit

import android.content.Context
import android.graphics.drawable.Drawable
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLEncoder

/** A carrier, shop or shipping platform. */
data class Brand(
    val id: String,
    val name: String,
    val kind: List<String>,
    val countries: List<String>,
    val domains: List<String>,
    val mail: List<String>,
    val aliases: List<String>,
    val group: String?,
    val parent: String?,
    val successor: String?,
    /** brand, tile and mark colour as #RRGGBB. */
    val colors: Map<String, String>,
    val trackingPatterns: List<TrackingPattern>,
    val trackingUrl: String?,
    val pickupName: String?,
    val pickupFinder: String?,
    val variants: Set<String>,
)

/** weak: only digits of a common length, so trust it only next to the carrier's name. */
data class TrackingPattern(val regex: Regex, val example: String, val weak: Boolean, val url: String?)

object ParcelKit {
    @Volatile private var cache: List<Brand>? = null

    /** Every brand, read once from the library's assets. */
    fun brands(context: Context): List<Brand> = cache ?: synchronized(this) {
        cache ?: parse(context.assets.open("parcelkit/brands.json").bufferedReader().use { it.readText() }).also { cache = it }
    }

    fun brand(context: Context, id: String): Brand? = brands(context).firstOrNull { it.id == id }

    /** The brand that sent a mail, from an address like "PostNL <noreply@mail.postnl.nl>" or a domain. */
    fun brandForEmail(context: Context, address: String): Brand? {
        val host = address.substringBefore('>').substringAfterLast('@').trim().lowercase()
        return byHost(brands(context), host, mailFirst = true)
    }

    /** The brand a link belongs to, such as a tracking link in a mail. */
    fun brandForUrl(context: Context, url: String): Brand? {
        val host = runCatching { URI(url).host }.getOrNull()?.lowercase() ?: return null
        return byHost(brands(context), host, mailFirst = false)
    }

    /** Tracking numbers in a text, optionally only for one carrier. */
    fun trackingNumbers(context: Context, text: String, only: Brand? = null): List<Pair<Brand, String>> {
        // Codes are letters and digits, some with a slash, dot or dash inside (Nacex: 0801/12345678).
        val tokens = Regex("[A-Z0-9][A-Z0-9./-]{6,40}[A-Z0-9]").findAll(text.uppercase()).map { it.value }.toList()
        val found = mutableListOf<Pair<Brand, String>>()
        for (b in only?.let { listOf(it) } ?: brands(context)) for (p in b.trackingPatterns) {
            if (p.weak && only == null && !isNamed(b, text)) continue
            for (code in tokens) if (p.regex.matches(code) && found.none { it.second == code }) found += b to code
        }
        return found
    }

    /** The public tracking page, or null when the carrier needs a postcode you didn't give. */
    fun trackingUrl(brand: Brand, code: String, postcode: String? = null, country: String? = null): String? {
        val t = brand.trackingPatterns.firstOrNull { it.url != null && it.regex.matches(code.uppercase()) }?.url ?: brand.trackingUrl ?: return null
        if ("{postcode}" in t && postcode.isNullOrBlank()) return null
        fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
        return t.replace("{code}", enc(code))
            .replace("{postcode}", enc(postcode.orEmpty().replace(" ", "")))
            .replace("{country}", enc(country.orEmpty().uppercase()))
    }

    /** The 64dp tile, symbol or mono mark (tint mono yourself). The symbol falls back to the tile. */
    fun drawable(context: Context, brand: Brand, variant: String = "mark"): Drawable? {
        val v = if (variant == "symbol" && "symbol" !in brand.variants) "mark" else variant
        val name = "parcelkit_${v}_${brand.id.replace('-', '_')}"
        val id = context.resources.getIdentifier(name, "drawable", context.packageName)
        return if (id == 0) null else ContextCompat.getDrawable(context, id)
    }

    private fun byHost(brands: List<Brand>, raw: String, mailFirst: Boolean): Brand? {
        val host = raw.removePrefix("www.")
        var best: Brand? = null
        var length = 0
        for (b in brands) for (d in if (mailFirst) b.mail + b.domains else b.domains + b.mail) {
            if ((host == d || host.endsWith(".$d")) && d.length > length) { best = b; length = d.length }
        }
        return best
    }

    private fun isNamed(b: Brand, text: String) = (listOf(b.name) + b.aliases).any {
        Regex("(^|[^\\p{L}])${Regex.escape(it)}([^\\p{L}]|$)", RegexOption.IGNORE_CASE).containsMatchIn(text)
    }

    private fun parse(json: String): List<Brand> {
        val array = JSONArray(json)
        fun JSONObject.strings(key: String) = optJSONArray(key)?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList()
        fun JSONObject.text(key: String) = if (has(key)) getString(key) else null
        return List(array.length()) { i ->
            val o = array.getJSONObject(i)
            val tracking = o.optJSONObject("tracking")
            val patterns = tracking?.optJSONArray("patterns")
            val colors = o.optJSONObject("colors")
            val files = o.optJSONObject("files")
            Brand(
                id = o.getString("id"), name = o.getString("name"), kind = o.strings("kind"),
                countries = o.strings("countries"), domains = o.strings("domains"), mail = o.strings("mail"),
                aliases = o.strings("aliases"), group = o.text("group"), parent = o.text("parent"), successor = o.text("successor"),
                colors = colors?.keys()?.asSequence()?.associateWith { colors.getString(it) } ?: emptyMap(),
                trackingPatterns = List(patterns?.length() ?: 0) { j ->
                    val p = patterns!!.getJSONObject(j)
                    TrackingPattern(Regex(p.getString("regex")), p.getString("example"), p.optBoolean("weak"), p.text("url"))
                },
                trackingUrl = tracking?.text("url"),
                pickupName = o.optJSONObject("pickup")?.text("name"), pickupFinder = o.optJSONObject("pickup")?.text("finder"),
                variants = files?.keys()?.asSequence()?.toSet() ?: emptySet(),
            )
        }
    }
}
