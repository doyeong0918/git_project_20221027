
package com.example.a12th

import android.os.Bundle
import android.widget.ImageView
import android.widget.Toast
import android.widget.ToggleButton
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    lateinit var backgroundImage: ImageView
    lateinit var light1: ImageView
    lateinit var light2: ImageView
    lateinit var light3: ImageView
    lateinit var toggleButton: ToggleButton

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        // 이미지와 버튼 연결
        backgroundImage = findViewById(R.id.backgroundImage)
        light1 = findViewById(R.id.light1)
        light2 = findViewById(R.id.light2)
        light3 = findViewById(R.id.light3)
        toggleButton = findViewById(R.id.toggleButton)

        // 초기 상태 OFF
        toggleButton.isChecked = false
        changeLight(false)

        // ToggleButton 클릭 이벤트
        toggleButton.setOnCheckedChangeListener { buttonView, isChecked ->

            if (isChecked) {
                // ON 상태
                changeLight(true)

            } else {
                // OFF 상태
                changeLight(false)
            }
        }
    }

    // 조명 상태 변경 함수
    fun changeLight(isOn: Boolean) {

        if (isOn) {

            // 밝은 배경
            backgroundImage.setImageResource(R.drawable.bg2)

            // 켜진 전등
            light1.setImageResource(R.drawable.light21)
            light2.setImageResource(R.drawable.light22)
            light3.setImageResource(R.drawable.light23)
            //토스트메시지 출력
            Toast.makeText(this,"ON",Toast.LENGTH_SHORT).show()

        } else {

            // 어두운 배경
            backgroundImage.setImageResource(R.drawable.bg1)

            // 꺼진 전등
            light1.setImageResource(R.drawable.light11)
            light2.setImageResource(R.drawable.light12)
            light3.setImageResource(R.drawable.light13)
            //토스트메시지 출력
            Toast.makeText(this,"OFF",Toast.LENGTH_SHORT).show()
        }
    }
}
