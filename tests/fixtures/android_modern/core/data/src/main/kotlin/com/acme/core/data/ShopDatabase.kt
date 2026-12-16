package com.acme.core.data

@Entity(tableName = "orders")
data class OrderEntity(@PrimaryKey val id: String)

@Dao
interface OrderDao { @Query("SELECT * FROM orders") fun all(): Flow<List<OrderEntity>> }

@Database(entities = [OrderEntity::class], version = 1)
abstract class ShopDatabase : RoomDatabase()
