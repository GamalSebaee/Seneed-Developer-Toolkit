package com.acme.ui.legacy

class SettingsActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        setContentView(R.layout.activity_settings)
    }
}

class InboxFragment : Fragment() {
    fun open() = findNavController().navigate(R.id.open_message)
}

class MessageFragment : Fragment()
