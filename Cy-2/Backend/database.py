
import mysql.connector

def get_db_connection():
    return mysql.connector.connect(
        host="localhost",
        user="root",
        password="SQL123SQL",
        database="cycletrack_final"
    )
